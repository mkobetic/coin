package coin

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func withCleanJournal(t *testing.T) {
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
	withCleanJournal(t)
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
	withCleanJournal(t)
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

func withTempDB(t *testing.T) string {
	t.Helper()
	withCleanJournal(t)
	dir := t.TempDir()
	origDB := DB
	origAcc := AccountsFile
	origCom := CommoditiesFile
	origPrices := PricesFile
	origTx := TransactionsFile
	DB = dir
	AccountsFile = filepath.Join(dir, AccountsFilename)
	CommoditiesFile = filepath.Join(dir, CommoditiesFilename)
	PricesFile = filepath.Join(dir, PricesFilename)
	TransactionsFile = filepath.Join(dir, TransactionsFilename)
	t.Cleanup(func() {
		DB = origDB
		AccountsFile = origAcc
		CommoditiesFile = origCom
		PricesFile = origPrices
		TransactionsFile = origTx
	})
	return dir
}

func writeTestFile(t *testing.T, dir, name, content string) {
	t.Helper()
	assert.NoError(t, os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600))
}

func Test_LoadAllSingleFileLayout(t *testing.T) {
	dir := withTempDB(t)
	writeTestFile(t, dir, CommoditiesFilename, "commodity CAD\n  format 1.00 CAD\n  default\n\ncommodity USD\n  format 1.00 USD\n  symbol USD\n")
	writeTestFile(t, dir, PricesFilename, "P 2020/01/01 USD 1.30 CAD\n")
	writeTestFile(t, dir, AccountsFilename, "account Assets:Bank\n  commodity CAD\n  ofx_acctid 111222\n\naccount Expenses:Food\n  commodity CAD\n")
	writeTestFile(t, dir, TransactionsFilename, "2020/01/05 Groceries\n  Expenses:Food 25.00 CAD\n  Assets:Bank\n")

	LoadAll()

	assert.Equal(t, len(Commodities), 2)
	assert.Equal(t, CommoditiesBySymbol["USD"], Commodities["USD"])
	assert.Equal(t, len(Prices), 1)
	assert.Equal(t, len(Transactions), 1)
	assert.Equal(t, FindAccountOfxId("111222").FullName, "Assets:Bank")
	assert.True(t, FindAccountOfxId("missing") == nil)
}

func Test_LoadAllMultiFileLayout(t *testing.T) {
	dir := withTempDB(t)
	writeTestFile(t, dir, CommoditiesFilename, "commodity CAD\n  format 1.00 CAD\n  default\n\ncommodity USD\n  format 1.00 USD\n")
	writeTestFile(t, dir, "2020.prices", "P 2020/01/01 USD 1.30 CAD\n")
	writeTestFile(t, dir, "2021.prices", "P 2021/01/01 USD 1.25 CAD\n")
	writeTestFile(t, dir, AccountsFilename, "account Assets:Bank\n  commodity CAD\n\naccount Expenses:Food\n  commodity CAD\n")
	writeTestFile(t, dir, "2020.coin", "2020/03/01 Coffee\n  Expenses:Food 5.00 CAD\n  Assets:Bank\n")
	writeTestFile(t, dir, "2021.coin", "2021/03/01 Lunch\n  Expenses:Food 15.00 CAD\n  Assets:Bank\n")

	LoadAll()

	assert.Equal(t, len(Prices), 2)
	assert.Equal(t, len(Transactions), 2)
	assert.Equal(t, Transactions[0].Description, "Coffee")
	assert.Equal(t, Transactions[1].Description, "Lunch")
}

func Test_MustFindCommodityPanicsWhenMissing(t *testing.T) {
	withCleanJournal(t)
	defer func() {
		if r := recover(); r == nil {
			t.Errorf("MustFindCommodity should have panicked for missing commodity")
		}
	}()
	MustFindCommodity("NOPE", "test.coin:1")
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
