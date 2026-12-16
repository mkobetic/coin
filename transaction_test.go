package coin

import (
	"bytes"
	"errors"
	"fmt"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/mkobetic/coin/assert"
)

func Test_ParseTransaction(t *testing.T) {
	r := strings.NewReader(`
2008/04/02 COSTCO WHOLESALE
  Expenses:Groceries       37.92 CAD
  Liabilities:Credit:AMEX  -37.92 CAD

2008/04/03
  Assets:Investments:Martin:RRSP:Archive:TDB162  462.250 TDB162
  Assets:Investments:Martin:RRSP:CAD             -6000.00 CAD

2008/04/03 [PR]PC #7959 BELL'S
  Expenses:Groceries   125.66 CAD
  Assets:Bank:Checking  -125.66 CAD
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	tr, ok := i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "COSTCO WHOLESALE")
	assert.Equal(t, len(tr.Postings), 2)

	i, err = p.Next("")
	assert.NoError(t, err)
	tr, ok = i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "")
	assert.Equal(t, len(tr.Postings), 2)

	i, err = p.Next("")
	assert.NoError(t, err)
	tr, ok = i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "[PR]PC #7959 BELL'S")
	assert.Equal(t, len(tr.Postings), 2)

}

func Test_ParseTransactionNotes(t *testing.T) {
	r := strings.NewReader(`
; first example
; with a short note
2018/10/01 payee1 ; hello
  AA 10.00 CAD
    ; single-line split note
  BB -10.00 CAD; short note

; multi-line note
2018/10/02 payee2 ; hello
  ; hello world
  ;   and again
  ;and again
  AA 50.00 CAD
  BB 50.00 CAD; hi
    ; ho
  CC -100.00 CAD
	; multi-line
  ; split
    ;note
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	tr, ok := i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "payee1")
	assert.EqualStrings(t, tr.Notes, "hello")
	assert.Equal(t, len(tr.Postings), 2)
	assert.EqualStrings(t, tr.Postings[0].Notes, "single-line split note")
	assert.EqualStrings(t, tr.Postings[1].Notes, "short note")

	i, err = p.Next("")
	assert.NoError(t, err)
	tr, ok = i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "payee2")
	assert.EqualStrings(t, tr.Notes, "hello", "hello world", "  and again", "and again")
	assert.Equal(t, len(tr.Postings), 3)
	assert.EqualStrings(t, tr.Postings[1].Notes, "hi", "ho")
	assert.EqualStrings(t, tr.Postings[2].Notes, "multi-line", "split", "note")
}

func Test_ParseTransactionCode(t *testing.T) {
	r := strings.NewReader(`
2018/10/01 (code) payee1 ; hello
  AA 10.00 CAD
  BB -10.00 CAD
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	tr, ok := i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "payee1")
	assert.Equal(t, tr.Code, "code")
	assert.EqualStrings(t, tr.Notes, "hello")
	assert.Equal(t, len(tr.Postings), 2)
}

func Test_ParseTransactionBalance(t *testing.T) {
	r := strings.NewReader(`
2018/10/01 payee1
  AA 1,010.00 CAD
  BB -1,010.00 CAD = 1,050.00 CAD
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	tr, ok := i.(*Transaction)
	assert.Equal(t, ok, true)
	assert.Equal(t, tr.Description, "payee1")
	assert.Equal(t, len(tr.Postings), 2)
	assert.Equal(t, fmt.Sprintf("%a", tr.Postings[0].Quantity), "1010.00")
	assert.Equal(t, fmt.Sprintf("%a", tr.Postings[1].Balance), "1050.00")
}

func Test_TransactionsByTimeDay(t *testing.T) {
	WithDate("2000/5/7", func() {
		var transactions TransactionsByTime
		for _, days := range []int{0, 0, 0, 1, 4, 4, 4, 7, 13, 13, 20} {
			posted := MustParseDate(fmt.Sprintf("+%dd", days))
			transactions = append(transactions, &Transaction{Posted: posted})
		}
		check := func(t *testing.T, day time.Time, count int) {
			transactions := transactions.Day(day)
			assert.Equal(t, len(transactions), count, "%v length mismatch", day)
			for i, tr := range transactions {
				assert.Equal(t, tr.Posted, day, "%v transaction %d posted date mismatch", day, i)
			}
		}
		check(t, transactions[0].Posted.AddDate(0, 0, -10), 0)
		check(t, transactions[0].Posted.AddDate(0, 0, -1), 0)
		check(t, transactions[0].Posted, 3)
		check(t, transactions[3].Posted, 1)
		check(t, transactions[3].Posted.AddDate(0, 0, 1), 0)
		check(t, transactions[4].Posted, 3)
		check(t, transactions[7].Posted, 1)
		check(t, transactions[8].Posted, 2)
		check(t, transactions[10].Posted, 1)
		check(t, transactions[10].Posted.AddDate(0, 0, 1), 0)
		check(t, transactions[10].Posted.AddDate(0, 0, 10), 0)
	})
}

func Test_TransactionsByTimeFindEqual(t *testing.T) {
	c := &Commodity{Id: "CAD", Decimals: 2}
	a1 := accountFromName("Assets:Bank")
	a2 := accountFromName("Expenses:Food")
	day := MustParseDate("2020/05/01")

	existing := &Transaction{
		Posted:      day,
		Description: "existing",
		file:        "2020.coin",
		line:        42,
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-10.00", c)},
			{Account: a2, Quantity: MustParseAmount("10.00", c)},
		},
	}
	query := &Transaction{
		Posted:      day,
		Description: "imported",
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-10.00", c)},
			{Account: a2, Quantity: MustParseAmount("10.00", c)},
		},
	}

	ts := TransactionsByTime{existing}
	found := ts.FindEqual(query)
	assert.True(t, found == existing, "FindEqual should return the existing slice element, not the query argument")
	assert.Equal(t, found.Location(), "2020.coin:42")
	assert.True(t, ts.Includes(query))

	other := &Transaction{
		Posted:      day,
		Description: "different amount",
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-20.00", c)},
			{Account: a2, Quantity: MustParseAmount("20.00", c)},
		},
	}
	assert.True(t, ts.FindEqual(other) == nil)
	assert.False(t, ts.Includes(other))
}

func Test_TransactionSortingEqualityAndMerge(t *testing.T) {
	c := &Commodity{Id: "CAD", Decimals: 2}
	a1 := &Account{Name: "Bank", FullName: "Assets:Bank", Commodity: c}
	a2 := &Account{Name: "Food", FullName: "Expenses:Food", Commodity: c}
	day1 := MustParseDate("2020/05/01")
	day2 := MustParseDate("2020/05/02")

	tAsserted := &Transaction{
		Posted:      day1,
		Description: "with balance",
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-10.00", c), Balance: MustParseAmount("90.00", c), BalanceAsserted: true},
			{Account: a2, Quantity: MustParseAmount("10.00", c)},
		},
	}
	tPlain := &Transaction{
		Posted:      day1,
		Description: "plain",
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-10.00", c)},
			{Account: a2, Quantity: MustParseAmount("10.00", c)},
		},
	}
	tLater := &Transaction{
		Posted:      day2,
		Description: "later",
		Code:        "C1",
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-5.00", c)},
		},
	}

	// Sort puts day1 plain before day1 balance-asserted, then day2
	list := TransactionsByTime{tLater, tAsserted, tPlain}
	sort.Sort(list)
	assert.Equal(t, list[0], tPlain)
	assert.Equal(t, list[1], tAsserted)
	assert.Equal(t, list[2], tLater)

	// IsEqual mismatch branches
	assert.False(t, tPlain.IsEqual(tLater))
	tDiffCode := &Transaction{Posted: day1, Code: "X", Postings: tPlain.Postings}
	assert.False(t, tPlain.IsEqual(tDiffCode))
	tDiffLen := &Transaction{Posted: day1, Postings: tPlain.Postings[:1]}
	assert.False(t, tPlain.IsEqual(tDiffLen))

	// MergeDuplicate copies missing balance and preserves existing balance
	tPlain.MergeDuplicate(tAsserted)
	assert.True(t, tPlain.Postings[0].BalanceAsserted)
	assert.Equal(t, tPlain.Postings[0].Balance.String(), "90.00")

	tOtherBal := &Transaction{
		Posted: day1,
		Postings: []*Posting{
			{Account: a1, Quantity: MustParseAmount("-10.00", c), Balance: MustParseAmount("999.00", c), BalanceAsserted: true},
			{Account: a2, Quantity: MustParseAmount("10.00", c)},
		},
	}
	tPlain.MergeDuplicate(tOtherBal)
	assert.Equal(t, tPlain.Postings[0].Balance.String(), "90.00")
}

func Test_TransactionPostMoveDropAndWrite(t *testing.T) {
	withCleanLedger(t)
	c := &Commodity{Id: "CAD", Decimals: 2}
	c2 := &Commodity{Id: "NBC814", Decimals: 4}
	a1 := &Account{Name: "Bank", FullName: "Assets:Bank", Commodity: c}
	a2 := &Account{Name: "Food", FullName: "Expenses:Food", Commodity: c}
	a3 := &Account{Name: "Dining", FullName: "Expenses:Dining", Commodity: c}
	aFund := &Account{Name: "Fund", FullName: "Assets:Fund", Commodity: c2}

	// Negative fromAmount places sTo first, sFrom second
	t1 := &Transaction{Posted: MustParseDate("2020/06/01"), Description: "Groceries", Code: "42", Notes: []string{"short note", "second line"}}
	t1.Post(a1, a2, MustParseAmount("-1234.56", c), MustParseAmount("5000.00", c))
	assert.Equal(t, len(t1.Postings), 2)
	assert.Equal(t, t1.Postings[0].Account, a2)
	assert.Equal(t, t1.Postings[1].Account, a1)
	assert.True(t, t1.Postings[1].BalanceAsserted)
	assert.Equal(t, t1.Other(t1.Postings[0]), t1.Postings[1])
	assert.True(t, (&Transaction{Postings: []*Posting{t1.Postings[0]}}).Other(t1.Postings[0]) == nil)
	assert.Equal(t, t1.Location(), "")

	// Positive fromAmount places sFrom first, sTo second
	t2 := &Transaction{Posted: MustParseDate("2020/06/02"), Description: "Buy fund"}
	t2.PostConversion(aFund, MustParseAmount("10.0000", c2), nil, a1, MustParseAmount("-200.00", c), nil)
	assert.Equal(t, t2.Postings[0].Account, aFund)
	assert.Equal(t, t2.Postings[1].Account, a1)

	// Posting.MoveTo (no-op same account, then move to a3)
	p := t1.Postings[0]
	p.MoveTo(a2)
	assert.Equal(t, len(a2.Postings), 1)
	p.MoveTo(a3)
	assert.Equal(t, p.Account, a3)
	assert.Equal(t, len(a2.Postings), 0)
	assert.Equal(t, len(a3.Postings), 1)

	// String & Write (normal, thousandSep, ledger, long note wrapping)
	assert.True(t, strings.Contains(p.String(), "Expenses:Dining"))
	assert.True(t, strings.Contains(t1.String(), "2020/06/01 (42) Groceries ; short note"))
	var buf bytes.Buffer
	assert.NoError(t, t1.Write(&buf, false, true))
	assert.True(t, strings.Contains(buf.String(), "1,234.56 CAD"))
	assert.True(t, strings.Contains(buf.String(), "= 5,000.00 CAD"))
	assert.True(t, strings.Contains(buf.String(), "  ; second line\n"))

	buf.Reset()
	assert.NoError(t, t2.Write(&buf, true, false))
	assert.True(t, strings.Contains(buf.String(), `"NBC814"`))

	// Write error propagation
	err := t1.Write(errWriter{}, false, false)
	assert.True(t, err != nil)
	assert.True(t, writeStrings(&buf, errors.New("prior"), "x") != nil)

	// DropTransactions removes postings from accounts
	Transactions = TransactionsByTime{t1, t2}
	DropTransactions()
	assert.Equal(t, len(Transactions), 0)
	assert.Equal(t, len(a1.Postings), 0)
	assert.Equal(t, len(a3.Postings), 0)
	assert.Equal(t, len(aFund.Postings), 0)
}

type errWriter struct{}

func (errWriter) Write([]byte) (int, error) { return 0, errors.New("boom") }
