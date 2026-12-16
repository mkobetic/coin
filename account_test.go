package coin

import (
	"bytes"
	"math/big"
	"strings"
	"testing"

	"github.com/mkobetic/coin/assert"
)

func Test_AccountFromName(t *testing.T) {
	for _, f := range []struct {
		full, name, parent string
	}{
		{"Income:Salary", "Salary", "Income"},
		{"Expenses:Utilities:Water", "Water", "Expenses:Utilities"},
		{"Root", "Root", ""},
	} {
		a := accountFromName(f.full)
		assert.Equal(t, a.Name, f.name)
		assert.Equal(t, a.ParentName(), f.parent)
	}
}

func Test_ParseAccount(t *testing.T) {
	r := strings.NewReader(`
account Assets:Investments:IVL:US
	note Investorline
	commodity USD
	closed 2000/10/01
	ofx_bankid 200000100
	ofx_acctid 500766075509175102
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	a, ok := i.(*Account)
	assert.Equal(t, ok, true)
	assert.Equal(t, a.Name, "US")
	assert.Equal(t, a.FullName, "Assets:Investments:IVL:US")
	assert.Equal(t, a.ParentName(), "Assets:Investments:IVL")
	assert.Equal(t, a.CommodityId, "USD")
	assert.Equal(t, a.Description, "Investorline")
	assert.Equal(t, a.OFXAcctId, "500766075509175102")
	assert.Equal(t, a.OFXBankId, "200000100")
	assert.True(t, a.IsClosed())
	assert.Equal(t, "2000/10/01", a.Closed.Format(DateFormat))
}

func Test_Postings(t *testing.T) {
	a := accountFromName("A")
	p1 := newPosting("2000/03", a)
	i, found := a.findPosting(p1)
	assert.False(t, found)
	assert.Equal(t, i, 0)
	a.addPosting(p1)
	assert.Equal(t, len(a.Postings), 1)
	assert.Equal(t, p1, a.Postings[0])
	p2 := newPosting("2000/07", a)
	i, found = a.findPosting(p2)
	assert.False(t, found)
	assert.Equal(t, i, 1)
	a.addPosting(p2)
	assert.Equal(t, len(a.Postings), 2)
	assert.Equal(t, p2, a.Postings[1])
	i, found = a.findPosting(p1)
	assert.True(t, found)
	assert.Equal(t, i, 0)
	p3 := newPosting("2000/03", a)
	i, found = a.findPosting(p3)
	assert.False(t, found)
	assert.Equal(t, i, 1)
	a.addPosting(p3)
	assert.Equal(t, len(a.Postings), 3)
	assert.Equal(t, a.Postings[1], p3)
	p4 := newPosting("2000/05", a)
	i, found = a.findPosting(p4)
	assert.False(t, found)
	assert.Equal(t, 2, i)
	a.addPosting(p4)
	assert.Equal(t, len(a.Postings), 4)
	a.deletePosting(p3)
	assert.Equal(t, len(a.Postings), 3)
	assert.Equal(t, cap(a.Postings), 4)
	assert.Equal(t, a.Postings[1], p4)
	p5 := a.addPosting(newPosting("2000/09", a))
	assert.Equal(t, len(a.Postings), 4)
	assert.Equal(t, a.Postings[3], p5)
	p6 := a.addPosting(newPosting("2000/01", a))
	assert.Equal(t, len(a.Postings), 5)
	assert.Equal(t, a.Postings[0], p6)
}

func newPosting(date string, a *Account) *Posting {
	d := MustParseDate(date)
	return &Posting{
		Account:     a,
		Quantity:    &Amount{big.NewInt(int64(d.Month())), cad},
		Transaction: &Transaction{Posted: d},
	}
}

func Test_AccountWriteRoundTripAndParseErrors(t *testing.T) {
	cFund := &Commodity{Id: "NBC814", Decimals: 4}
	a := &Account{
		Name:        "Fund",
		FullName:    "Assets:Fund",
		Description: "Index fund",
		CommodityId: "NBC814",
		Commodity:   cFund,
		Closed:      MustParseDate("2021/05/01"),
		OFXBankId:   "123",
		OFXAcctId:   "456789",
		CSVAcctId:   "csv1",
	}

	// Write with ledger=false and re-parse
	var buf bytes.Buffer
	assert.NoError(t, a.Write(&buf, false))
	p := NewParser(&buf)
	i, err := p.Next("accounts.coin")
	assert.NoError(t, err)
	got := i.(*Account)
	assert.Equal(t, got.FullName, a.FullName)
	assert.Equal(t, got.Description, a.Description)
	assert.Equal(t, got.CommodityId, a.CommodityId)
	assert.Equal(t, got.Closed.Format(DateFormat), "2021/05/01")
	assert.Equal(t, got.OFXBankId, "123")
	assert.Equal(t, got.OFXAcctId, "456789")
	assert.Equal(t, got.CSVAcctId, "csv1")
	assert.Equal(t, got.Location(), "accounts.coin:1")
	assert.Equal(t, a.Location(), "")

	// Write with ledger=true omits OFX/CSV directives and quotes commodity
	buf.Reset()
	assert.NoError(t, a.Write(&buf, true))
	out := buf.String()
	assert.True(t, strings.Contains(out, `commodity "NBC814"`))
	assert.False(t, strings.Contains(out, "ofx_bankid"))
	assert.False(t, strings.Contains(out, "ofx_acctid"))
	assert.False(t, strings.Contains(out, "csv_acctid"))

	// Unrecognized line in account body returns error
	_, err = NewParser(strings.NewReader("account Assets:Bad\n  bogus 123\n")).Next("bad.coin")
	assert.True(t, err != nil)
}

func Test_AccountTreeHelpersAndCheckPostings(t *testing.T) {
	withCleanLedger(t)
	c := &Commodity{Id: "CAD", Decimals: 2}
	root := &Account{Name: "Root", FullName: "Root", Commodity: c}
	Root = root
	parent := &Account{Name: "Assets", FullName: "Assets", Commodity: c}
	child := &Account{Name: "Bank", FullName: "Assets:Bank", Commodity: c}
	root.adopt(parent)
	parent.adopt(child)

	assert.Equal(t, parent.Depth(), 1)
	assert.Equal(t, child.Depth(), 2)

	// FirstWithChildrenDo visits children before parent
	var order []string
	parent.FirstWithChildrenDo(func(a *Account) {
		order = append(order, a.FullName)
	})
	assert.EqualStrings(t, order, "Assets:Bank", "Assets")

	// Empty CheckPostings is a no-op
	parent.CheckPostings()
	assert.True(t, parent.Balance().IsZero())

	// CheckPostings computes running balances and checks assertions
	t1 := &Transaction{Posted: MustParseDate("2020/01/01")}
	p1 := &Posting{Account: child, Transaction: t1, Quantity: MustParseAmount("100.00", c)}
	t2 := &Transaction{Posted: MustParseDate("2020/01/02")}
	p2 := &Posting{Account: child, Transaction: t2, Quantity: MustParseAmount("-30.00", c), Balance: MustParseAmount("70.00", c), BalanceAsserted: true}
	child.addPosting(p1)
	child.addPosting(p2)
	child.CheckPostings()
	assert.Equal(t, child.Balance().String(), "70.00")
	assert.Equal(t, p1.Balance.String(), "100.00")
	assert.True(t, strings.Contains(child.String(), "70.00 CAD"))
	assert.True(t, strings.Contains(child.String(), "Assets:Bank [2]"))

	// deletePosting for absent posting is a no-op
	absent := &Posting{Account: child, Transaction: &Transaction{Posted: MustParseDate("2020/01/05")}}
	child.deletePosting(absent)
	assert.Equal(t, len(child.Postings), 2)
}

func Test_AccountAdoptPanics(t *testing.T) {
	parent := accountFromName("Assets")
	child := accountFromName("Assets:Bank")
	parent.adopt(child)

	// Duplicate adoption panics
	func() {
		defer func() {
			if r := recover(); r == nil {
				t.Errorf("expected panic on duplicate child adoption")
			}
		}()
		parent.adopt(child)
	}()

	// Cycle adoption panics (child adopting parent)
	func() {
		defer func() {
			if r := recover(); r == nil {
				t.Errorf("expected panic on cycle adoption")
			}
		}()
		child.adopt(parent)
	}()
}

func Test_ShortenAccountName(t *testing.T) {
	assert.Equal(t, ShortenAccountName("Assets:Bank", 20), "Assets:Bank")
	assert.Equal(t, ShortenAccountName("Assets:Investments:Checking", 15), "A:Inve:Checking")
	assert.Equal(t, ShortenAccountName("Assets:Investments:Checking", 12), "A:I:Checking")
	assert.Equal(t, ShortenAccountName("Assets::Checking", 10), "A::Checkin")
	assert.Equal(t, ShortenAccountName("A:B", 1), "A:B")
}
