package coin

import (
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
