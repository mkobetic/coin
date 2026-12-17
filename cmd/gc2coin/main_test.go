package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func seedMultiYearJournal(t *testing.T) {
	t.Helper()
	coin.Reset()
	t.Cleanup(coin.Reset)

	coin.Load(strings.NewReader(`
commodity CAD
  note Canadian Dollar
  format 1.00 CAD
  default

commodity NBC814
  note Index Fund
  format 1.0000 NBC814

P 2013/11/05 NBC814 10.00 CAD
P 2013/11/13 NBC814 10.50 CAD
P 2015/12/08 NBC814 12.00 CAD

account Assets:Bank
  commodity CAD

account Assets:Fund
  commodity NBC814

account Expenses:Food
  commodity CAD

2013/05/01 Lunch
  Expenses:Food 15.00 CAD
  Assets:Bank

2013/06/01 Dinner
  Expenses:Food 25.00 CAD
  Assets:Bank

2015/02/10 Buy Fund
  Assets:Fund 10.0000 NBC814
  Assets:Bank -100.00 CAD
`), "seed.coin")
	coin.ResolveAll()
	// Add a GnuCash template commodity which gc2coin must skip
	coin.Commodities["template"] = &coin.Commodity{Id: "template", Name: "template"}
}

func TestExportToStdoutAndLedgerFormat(t *testing.T) {
	seedMultiYearJournal(t)

	var out bytes.Buffer
	export("", false, true, &out)
	got := out.String()

	assert.False(t, strings.Contains(got, "commodity template"), "template commodity should be skipped")
	assert.True(t, strings.Contains(got, `commodity "NBC814"`), "expected ledger-quoted commodity:\n%s", got)
	assert.True(t, strings.Contains(got, `P 2013/11/05 "NBC814" 10.00 CAD`), "got:\n%s", got)
	assert.True(t, strings.Contains(got, "account Assets:Bank"), "got:\n%s", got)
	assert.True(t, strings.Contains(got, "2015/02/10 Buy Fund"), "got:\n%s", got)
}

func TestExportSingleFileDirectory(t *testing.T) {
	seedMultiYearJournal(t)
	dir := t.TempDir()

	export(dir, false, false, nil)

	for _, fn := range []string{
		coin.CommoditiesFilename,
		coin.PricesFilename,
		coin.AccountsFilename,
		coin.TransactionsFilename,
	} {
		data, err := os.ReadFile(filepath.Join(dir, fn))
		assert.NoError(t, err, "missing %s", fn)
		assert.True(t, len(data) > 0, "empty %s", fn)
	}

	// Verify exported directory reloads cleanly
	origDB, origAcc, origCom, origPrices, origTx := coin.DB, coin.AccountsFile, coin.CommoditiesFile, coin.PricesFile, coin.TransactionsFile
	t.Cleanup(func() {
		coin.DB, coin.AccountsFile, coin.CommoditiesFile, coin.PricesFile, coin.TransactionsFile = origDB, origAcc, origCom, origPrices, origTx
	})
	coin.Reset()
	coin.DB = dir
	coin.AccountsFile = filepath.Join(dir, coin.AccountsFilename)
	coin.CommoditiesFile = filepath.Join(dir, coin.CommoditiesFilename)
	coin.PricesFile = filepath.Join(dir, coin.PricesFilename)
	coin.TransactionsFile = filepath.Join(dir, coin.TransactionsFilename)
	coin.LoadAll()
	assert.Equal(t, len(coin.Commodities), 2)
	assert.Equal(t, len(coin.Prices), 3)
	assert.Equal(t, len(coin.Transactions), 3)
}

func TestExportYearlySplitAndEmptySlices(t *testing.T) {
	seedMultiYearJournal(t)
	dir := t.TempDir()

	export(dir, true, false, nil)

	// Verify 2013 and 2015 price files have the exact right entries (regression for shadowed year bug)
	p2013, err := os.ReadFile(filepath.Join(dir, "2013.prices"))
	assert.NoError(t, err)
	assert.Equal(t, strings.Count(string(p2013), "P 2013/"), 2)
	assert.False(t, strings.Contains(string(p2013), "2015/"))

	p2015, err := os.ReadFile(filepath.Join(dir, "2015.prices"))
	assert.NoError(t, err)
	assert.Equal(t, strings.Count(string(p2015), "P 2015/"), 1)

	// Verify 2013 and 2015 transaction files
	t2013, err := os.ReadFile(filepath.Join(dir, "2013.coin"))
	assert.NoError(t, err)
	assert.True(t, strings.Contains(string(t2013), "Lunch"))
	assert.True(t, strings.Contains(string(t2013), "Dinner"))
	assert.False(t, strings.Contains(string(t2013), "Buy Fund"))

	t2015, err := os.ReadFile(filepath.Join(dir, "2015.coin"))
	assert.NoError(t, err)
	assert.True(t, strings.Contains(string(t2015), "Buy Fund"))

	// Empty prices & transactions in -y mode must not panic
	coin.Reset()
	coin.Commodities["CAD"] = &coin.Commodity{Id: "CAD", Decimals: 2}
	emptyDir := t.TempDir()
	export(emptyDir, true, false, nil)
	_, err = os.Stat(filepath.Join(emptyDir, coin.CommoditiesFilename))
	assert.NoError(t, err)
}
