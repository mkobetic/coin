package coin

import (
	"testing"

	"github.com/mkobetic/coin/assert"
)

func withCleanLedger(t *testing.T) {
	t.Helper()
	origDefault := DefaultCommodityId
	origCommodities := Commodities
	origBySymbol := CommoditiesBySymbol
	origPrices := Prices
	origAccounts := AccountsByName
	origRoot := Root
	origUnbalanced := Unbalanced
	origTransactions := Transactions
	origTests := Tests
	Reset()
	t.Cleanup(func() {
		DefaultCommodityId = origDefault
		Commodities = origCommodities
		CommoditiesBySymbol = origBySymbol
		Prices = origPrices
		AccountsByName = origAccounts
		Root = origRoot
		Unbalanced = origUnbalanced
		Transactions = origTransactions
		Tests = origTests
	})
}

func Test_Reset(t *testing.T) {
	withCleanLedger(t)
	DefaultCommodityId = "USD"
	Commodities["USD"] = &Commodity{Id: "USD", Decimals: 2, Symbol: "USD"}
	CommoditiesBySymbol["USD"] = Commodities["USD"]
	Prices = []*Price{{CommodityId: "USD"}}
	AccountsByName["Assets"] = accountFromName("Assets")
	Root = accountFromName("Root")
	Unbalanced = accountFromName("Unbalanced")
	Transactions = TransactionsByTime{{Description: "test"}}
	Tests = []*Test{{Cmd: "bal"}}

	Reset()

	assert.Equal(t, DefaultCommodityId, "CAD")
	assert.Equal(t, len(Commodities), 0)
	assert.Equal(t, len(CommoditiesBySymbol), 0)
	assert.Equal(t, len(Prices), 0)
	assert.Equal(t, len(AccountsByName), 0)
	assert.True(t, Root == nil)
	assert.True(t, Unbalanced == nil)
	assert.Equal(t, len(Transactions), 0)
	assert.Equal(t, len(Tests), 0)
}

func Test_MustFindAccount(t *testing.T) {
	withCleanLedger(t)
	Commodities["CAD"] = &Commodity{Id: "CAD", Decimals: 2}
	for _, name := range []string{
		"Expenses",
		"Expenses:Food",
		"Expenses:Rent",
		"Expenses2",
		"Assets:Expenses",
	} {
		AccountsByName[name] = accountFromName(name)
	}
	ResolveAccounts()

	// Exact match
	assert.Equal(t, MustFindAccount("Expenses:Food").FullName, "Expenses:Food")
	// Single regex match
	assert.Equal(t, MustFindAccount("rent").FullName, "Expenses:Rent")
	// Multiple matches sharing a common parent (Expenses, Expenses:Food, Expenses:Rent)
	assert.Equal(t, MustFindAccount("^Expenses(:|$)").FullName, "Expenses")

	// Multiple matches where as[1] is a child of as[0] but as[2] is NOT a child (regression for broken loop)
	mustPanic := func(pattern string) {
		t.Helper()
		defer func() {
			if r := recover(); r == nil {
				t.Errorf("MustFindAccount(%q) should have panicked", pattern)
			}
		}()
		MustFindAccount(pattern)
	}
	// Matches Expenses, Expenses:Food, Expenses:Rent, Expenses2 (Expenses2 is NOT a child of Expenses)
	mustPanic("^Expenses")
	// Matches Assets:Expenses, Expenses, Expenses:Food, Expenses:Rent, Expenses2 (not an exact match)
	mustPanic("exp")
	// No match
	mustPanic("NonExistent")
}

func Test_MatchAccountName(t *testing.T) {
	for _, tf := range []struct {
		pattern string
		matches []string
		fails   []string
	}{
		{
			"ex",
			[]string{"Expenses", "Income:Extra", "Investments:Forex:USD"},
			[]string{"Fees", "Root"},
		},
		{
			"^ex",
			[]string{"Expenses"},
			[]string{"Income:Extra", "Investments:Forex:USD"},
		},
		{
			"e::c",
			[]string{"Expenses:Travel:CAD", "Expenses:CAD", "Investments:Forex:CAD"},
			[]string{"Expenses", "Root"},
		},
		{
			"l::mc$",
			[]string{"Liabilities:Credit:MC"},
			[]string{"Liabilities:Credit:MC2", "Liabilities:Credit:MC:XX"},
		},
	} {
		rx := ToRegex(tf.pattern)
		for _, m := range tf.matches {
			if !rx.MatchString(m) {
				t.Errorf("%s should match %s\nregexp: %s", tf.pattern, m, rx.String())
			}
		}
		for _, m := range tf.fails {
			if rx.MatchString(m) {
				t.Errorf("%s should not match %s", tf.pattern, m)
			}
		}
	}
}
