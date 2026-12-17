package coin

import (
	"math/big"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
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

func Test_AccountParseErrorsAndLocation(t *testing.T) {
	assert.Equal(t, (&Account{FullName: "Assets"}).Location(), "")

	// Unrecognized line in account body returns error
	_, err := NewParser(strings.NewReader("account Assets:Bad\n  bogus 123\n")).Next("bad.coin")
	assert.True(t, err != nil)
}

func Test_AccountTreeHelpersAndCheckPostings(t *testing.T) {
	withCleanJournal(t)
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
