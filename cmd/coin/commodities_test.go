package main

import (
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
	finance "github.com/piquette/finance-go"
)

func TestCmdCommoditiesInitAndUnknownArg(t *testing.T) {
	dir := withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, `
commodity CAD
  format 1.00 CAD
  default

commodity USD
  format 1.00 USD
`)
	writeJournalFile(t, dir, coin.PricesFilename, "P 2020/01/01 USD 1.30 CAD\n")

	// init without -p or arg loads only commodities
	cmd := (&cmdCommodities{}).newCommand("com").(*cmdCommodities)
	assert.NoError(t, cmd.Parse(nil))
	cmd.init()
	assert.Equal(t, len(coin.Commodities), 2)
	assert.Equal(t, len(coin.Prices), 0)

	// init with -p loads and resolves prices
	coin.Reset()
	cmdP := (&cmdCommodities{}).newCommand("com").(*cmdCommodities)
	assert.NoError(t, cmdP.Parse([]string{"-p"}))
	cmdP.init()
	assert.Equal(t, len(coin.Prices), 1)

	// Unknown commodity arg produces empty stdout
	cmdUnknown := (&cmdCommodities{}).newCommand("com").(*cmdCommodities)
	assert.NoError(t, cmdUnknown.Parse([]string{"NOPE"}))
	var out bytes.Buffer
	cmdUnknown.execute(&out)
	assert.Equal(t, out.String(), "")
}

func TestCmdCommoditiesGetQuotesOffline(t *testing.T) {
	dir := withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, `
commodity CAD
  format 1.00 CAD
  default

commodity USD
  format 1.00 USD

commodity VCN
  format 1.00 VCN
  symbol VCN.TO

commodity PRIV
  format 1.00 PRIV
  nomarket

commodity BAD
  format 1.00 BAD
  symbol BAD.TO

commodity UNKCUR
  format 1.00 UNKCUR
  symbol UNK.TO
`)

	origQuote, origForex := fetchQuote, fetchForex
	t.Cleanup(func() {
		fetchQuote = origQuote
		fetchForex = origForex
	})

	fetchQuote = func(symbol string) (*finance.Quote, error) {
		switch symbol {
		case "VCN.TO":
			return &finance.Quote{CurrencyID: "CAD", RegularMarketPrice: 1234.56}, nil
		case "UNK.TO":
			return &finance.Quote{CurrencyID: "ZZZ", RegularMarketPrice: 10.0}, nil
		default:
			return nil, errors.New("quote lookup failed")
		}
	}
	fetchForex = func(pair string) (*finance.ForexPair, error) {
		if pair == "USDCAD=X" {
			return &finance.ForexPair{
				Quote: finance.Quote{CurrencyID: "CAD", RegularMarketPrice: 1.35},
			}, nil
		}
		return nil, errors.New("unexpected forex pair: " + pair)
	}

	today := time.Now().Format(coin.DateFormat)

	// Standard -q output
	cmd := (&cmdCommodities{}).newCommand("com").(*cmdCommodities)
	assert.NoError(t, cmd.Parse([]string{"-q"}))
	cmd.init()
	var out bytes.Buffer
	cmd.execute(&out)
	got := out.String()
	assert.True(t, strings.Contains(got, "P "+today+" USD 1.35 CAD\n"), "got:\n%s", got)
	assert.True(t, strings.Contains(got, "P "+today+" VCN 1234.56 CAD\n"), "got:\n%s", got)
	assert.False(t, strings.Contains(got, "PRIV"))
	assert.False(t, strings.Contains(got, "BAD"))
	assert.False(t, strings.Contains(got, "UNKCUR"))

	// -q -ts output with thousand separators
	out.Reset()
	cmdTS := (&cmdCommodities{}).newCommand("com").(*cmdCommodities)
	assert.NoError(t, cmdTS.Parse([]string{"-q", "-ts"}))
	cmdTS.execute(&out)
	assert.True(t, strings.Contains(out.String(), "P "+today+" VCN 1,234.56 CAD\n"), "got:\n%s", out.String())
}
