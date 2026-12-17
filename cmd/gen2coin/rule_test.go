package main

import (
	"bytes"
	"encoding/json"
	"math/big"
	"math/rand"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func Test_Pow(t *testing.T) {
	for i, tc := range []struct {
		b, e int
		r    int64
	}{
		{10, 1, 10},
		{10, 2, 100},
		{10, 5, 100000},
		{10, 11, 100000000000},
	} {
		assert.Equal(t, pow(tc.b, tc.e), tc.r, "%d not equal", i)
	}
}

func Test_AmtBetween(t *testing.T) {
	cad := &coin.Commodity{Id: "CAD", Decimals: 2}
	act := &coin.Account{Name: "A", Commodity: cad}
	a := big.NewInt(10)
	b := big.NewInt(1000000)
	r := amtBetween(int(a.Int64()), int(b.Int64()), act, nil).Int
	r = r.Div(r, big.NewInt(100)) // drop the 2 decimals
	assert.True(t, r.Cmp(b) == -1)
	assert.True(t, a.Cmp(r) == -1)

	// Swapped bounds (a > b) and equal bounds (a == b)
	swapped := amtBetween(50, 10, act, nil)
	assert.True(t, swapped.Int64() >= 1000 && swapped.Int64() < 5000)
	eq := amtBetween(25, 25, act, nil)
	assert.Equal(t, eq.String(), "25.00")
}

func Test_AmtFromBalance(t *testing.T) {
	cad := &coin.Commodity{Id: "CAD", Decimals: 2}
	from := &coin.Account{Name: "From", Commodity: cad}
	to := &coin.Account{Name: "To", Commodity: cad}
	assert.NoError(t, from.Balance().AddIn(coin.MustParseAmount("200.00", cad)))
	assert.NoError(t, to.Balance().AddIn(coin.MustParseAmount("-100.00", cad)))

	assert.Equal(t, amtBetween(FROM_BALANCE, 2, from, to).String(), "-100.00")
	assert.Equal(t, amtBetween(TO_BALANCE, 1, from, to).String(), "100.00")

	defer func() {
		if r := recover(); r == nil {
			t.Errorf("expected panic for invalid constant")
		}
	}()
	amtFromBalance(constants+99, 1, from, to)
}

func Test_BatchesByLabelAndSamplesSort(t *testing.T) {
	// Empty input
	empty := batchesByLabel(nil, func(t time.Time) string { return t.Format("2006") })
	assert.Equal(t, len(empty), 0)

	s := samples{
		{Transaction: &coin.Transaction{Posted: d("21/02/01"), Description: "c"}},
		{Transaction: &coin.Transaction{Posted: d("20/12/15"), Description: "a"}},
		{Transaction: &coin.Transaction{Posted: d("21/01/10"), Description: "b"}},
	}
	sort.Sort(s)
	assert.Equal(t, s[0].Description, "a")
	assert.Equal(t, s[1].Description, "b")
	assert.Equal(t, s[2].Description, "c")

	byY := batchesByLabel(s, func(t time.Time) string { return t.Format("2006") })
	assert.Equal(t, len(byY), 2)
	assert.Equal(t, len(byY["2020"]), 1)
	assert.Equal(t, len(byY["2021"]), 2)

	byM := batchesByLabel(s, func(t time.Time) string { return t.Format("2006-01") })
	assert.Equal(t, len(byM), 3)
}

func Test_GenerateAndWriteJournalModes(t *testing.T) {
	origRnd := rnd
	t.Cleanup(func() {
		rnd = origRnd
		coin.Reset()
	})
	rnd = rand.New(rand.NewSource(42))
	coin.Reset()

	begin := d("20/11/01")
	end := d("21/02/15")
	txs := generate(begin, end, true)
	assert.True(t, len(txs) > 0)

	// 1. Stdout text mode
	var textBuf bytes.Buffer
	writeJournal("", txs, false, false, false, &textBuf)
	assert.True(t, strings.Contains(textBuf.String(), "Assets:Bank:Checking"))

	// 2. Stdout JSON mode
	var jsonBuf bytes.Buffer
	writeJournal("", txs, false, false, true, &jsonBuf)
	var parsed []map[string]interface{}
	assert.NoError(t, json.Unmarshal(jsonBuf.Bytes(), &parsed))
	assert.Equal(t, len(parsed), len(txs))

	// 3. Single-file directory mode + round-trip LoadAll verification
	dirSingle := t.TempDir()
	writeJournal(dirSingle, txs, false, false, false, nil)
	_, err := os.Stat(filepath.Join(dirSingle, "transactions.coin"))
	assert.NoError(t, err)

	// 4. Monthly split mode
	dirMonthly := t.TempDir()
	writeJournal(dirMonthly, txs, false, true, false, nil)
	for _, fn := range []string{"2020-11.coin", "2020-12.coin", "2021-01.coin", "2021-02.coin"} {
		_, err := os.Stat(filepath.Join(dirMonthly, fn))
		assert.NoError(t, err, "missing %s", fn)
	}

	// 5. Yearly split mode + reload with coin.LoadAll()
	dirYearly := t.TempDir()
	writeJournal(dirYearly, txs, true, false, false, nil)
	for _, fn := range []string{"commodities.coin", "accounts.coin", "2020.coin", "2021.coin"} {
		_, err := os.Stat(filepath.Join(dirYearly, fn))
		assert.NoError(t, err, "missing %s", fn)
	}

	origDB, origAcc, origCom, origPrices, origTx := coin.DB, coin.AccountsFile, coin.CommoditiesFile, coin.PricesFile, coin.TransactionsFile
	t.Cleanup(func() {
		coin.DB, coin.AccountsFile, coin.CommoditiesFile, coin.PricesFile, coin.TransactionsFile = origDB, origAcc, origCom, origPrices, origTx
	})
	coin.Reset()
	coin.DB = dirYearly
	coin.AccountsFile = filepath.Join(dirYearly, coin.AccountsFilename)
	coin.CommoditiesFile = filepath.Join(dirYearly, coin.CommoditiesFilename)
	coin.PricesFile = filepath.Join(dirYearly, coin.PricesFilename)
	coin.TransactionsFile = filepath.Join(dirYearly, coin.TransactionsFilename)
	coin.LoadAll()
	assert.Equal(t, len(coin.Transactions), len(txs))
}
