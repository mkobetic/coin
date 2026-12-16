package coin

import (
	"bytes"
	"fmt"
	"strings"
	"testing"

	"github.com/mkobetic/coin/assert"
)

func Test_ParseCommodity(t *testing.T) {
	r := strings.NewReader(`
commodity NBC814
  note Altamira Precision Canadian Index Fund
  format 1,000.0000 NBC814

commodity BND
  note Vanguard Total Bond Market ETF
  format 1 BND
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	c, ok := i.(*Commodity)
	assert.Equal(t, ok, true)
	assert.Equal(t, c.Id, "NBC814")
	assert.Equal(t, c.Name, "Altamira Precision Canadian Index Fund")
	assert.Equal(t, c.Decimals, 4)

	i, err = p.Next("")
	assert.NoError(t, err)
	c, ok = i.(*Commodity)
	assert.Equal(t, ok, true)
	assert.Equal(t, c.Id, "BND")
	assert.Equal(t, c.Name, "Vanguard Total Bond Market ETF")
	assert.Equal(t, c.Decimals, 0)
}

func Test_CommodityConvert(t *testing.T) {
	cad := &Commodity{Id: "CAD", Decimals: 2}
	usd := &Commodity{Id: "USD", Decimals: 2}
	shrs := &Commodity{Id: "SHRS", Decimals: 4}
	bnd := &Commodity{Id: "BND", Decimals: 0}
	btc := &Commodity{Id: "BTC", Decimals: 4}
	eur := &Commodity{Id: "EUR", Decimals: 2}

	shrs.AddPrice(&Price{Commodity: shrs, Currency: usd, Value: MustParseAmount("2.00", usd)})
	usd.AddPrice(&Price{Commodity: usd, Currency: cad, Value: MustParseAmount("1.35", cad)})
	// Cycle USD <-> EUR (with EUR having no path to CAD)
	usd.AddPrice(&Price{Commodity: usd, Currency: eur, Value: MustParseAmount("0.90", eur)})
	eur.AddPrice(&Price{Commodity: eur, Currency: usd, Value: MustParseAmount("1.10", usd)})
	// 0-decimal commodity to 4-decimal commodity
	bnd.AddPrice(&Price{Commodity: bnd, Currency: btc, Value: MustParseAmount("0.1234", btc)})

	// Identity conversion
	amtCAD := MustParseAmount("10.00", cad)
	got, err := cad.Convert(amtCAD, cad)
	assert.NoError(t, err)
	assert.Equal(t, got.Commodity, cad)
	assert.Equal(t, fmt.Sprintf("%a", got), "10.00")

	// Direct 1-hop conversion with different decimals (4 -> 2)
	amtShrs := MustParseAmount("10.0000", shrs)
	got, err = usd.Convert(amtShrs, shrs)
	assert.NoError(t, err)
	assert.Equal(t, got.Commodity, usd)
	assert.Equal(t, fmt.Sprintf("%a", got), "20.00")

	// Direct 1-hop conversion from 0 decimals to 4 decimals (must not truncate to 0)
	amtBnd := MustParseAmount("3", bnd)
	got, err = btc.Convert(amtBnd, bnd)
	assert.NoError(t, err)
	assert.Equal(t, got.Commodity, btc)
	assert.Equal(t, fmt.Sprintf("%a", got), "0.3702")

	// Multi-hop conversion (SHRS -> USD -> CAD)
	got, err = cad.Convert(amtShrs, shrs)
	assert.NoError(t, err)
	assert.Equal(t, got.Commodity, cad)
	assert.Equal(t, fmt.Sprintf("%a", got), "27.00")

	// Unreachable target with cycle present (must terminate with error)
	_, err = btc.Convert(amtShrs, shrs)
	assert.True(t, err != nil, "expected error for unreachable commodity conversion")
}

func Test_CommodityParseAllFieldsAndErrors(t *testing.T) {
	withCleanLedger(t)
	r := strings.NewReader(`
commodity USD
  note US Dollar
  format 1,000.00 USD
  nomarket
  symbol USD.TO
  default
`)
	p := NewParser(r)
	i, err := p.Next("commodities.coin")
	assert.NoError(t, err)
	c := i.(*Commodity)
	assert.Equal(t, c.Id, "USD")
	assert.Equal(t, c.Name, "US Dollar")
	assert.Equal(t, c.Decimals, 2)
	assert.True(t, c.NoMarket)
	assert.Equal(t, c.Symbol, "USD.TO")
	assert.Equal(t, DefaultCommodityId, "USD")
	assert.Equal(t, c.Location(), "commodities.coin:2")
	assert.Equal(t, (&Commodity{Id: "X"}).Location(), "")

	// Unrecognized directive returns error
	p2 := NewParser(strings.NewReader("commodity BAD\n  unknown foo\n"))
	_, err = p2.Next("bad.coin")
	assert.True(t, err != nil)
}

func Test_CommodityWriteRoundTripAndHelpers(t *testing.T) {
	c := &Commodity{
		Id:       "NBC814",
		Name:     "Index Fund",
		Decimals: 4,
		NoMarket: true,
	}
	assert.Equal(t, c.SafeId(false), "NBC814")
	assert.Equal(t, c.SafeId(true), `"NBC814"`)
	// Cached quotedId
	assert.Equal(t, c.SafeId(true), `"NBC814"`)

	plain := &Commodity{Id: "CAD", Decimals: 2}
	assert.Equal(t, plain.SafeId(true), "CAD")

	// Write with ledger=false and re-parse
	var buf bytes.Buffer
	assert.NoError(t, c.Write(&buf, false))
	p := NewParser(&buf)
	i, err := p.Next("roundtrip.coin")
	assert.NoError(t, err)
	got := i.(*Commodity)
	assert.Equal(t, got.Id, c.Id)
	assert.Equal(t, got.Name, c.Name)
	assert.Equal(t, got.Decimals, c.Decimals)
	assert.Equal(t, got.NoMarket, c.NoMarket)

	// Write with ledger=true quotes commodity containing digits
	buf.Reset()
	assert.NoError(t, c.Write(&buf, true))
	assert.True(t, strings.Contains(buf.String(), `commodity "NBC814"`))
	assert.True(t, strings.Contains(buf.String(), `format 1.0000 "NBC814"`))

	// Write 0-decimal commodity
	c0 := &Commodity{Id: "BND", Decimals: 0}
	buf.Reset()
	assert.NoError(t, c0.Write(&buf, false))
	assert.Equal(t, buf.String(), "commodity BND\n  format 1 BND\n")

	// String / Format with and without prices, Currencies
	assert.Equal(t, plain.String(), "CAD")
	assert.Equal(t, fmt.Sprintf("%d", plain), "CAD")
	c.AddPrice(&Price{
		Commodity: c,
		Currency:  plain,
		Value:     MustParseAmount("1234.56", plain),
		Time:      MustParseDate("2020/06/01"),
	})
	assert.Equal(t, len(c.Currencies()), 1)
	assert.Equal(t, c.Currencies()[0], plain)
	assert.Equal(t, c.String(), "NBC814: 2020/06/01 1234.56 CAD [1]")
	assert.Equal(t, fmt.Sprintf("%d", c), "NBC814: 2020/06/01 1,234.56 CAD [1]")

	// NewAmountFloat & SetFraction
	fAmt := plain.NewAmountFloat(12.34)
	assert.Equal(t, fAmt.String(), "12.34")
	var fracC Commodity
	fracC.SetFraction(1000)
	assert.Equal(t, fracC.Decimals, 3)
}
