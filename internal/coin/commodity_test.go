package coin

import (
	"fmt"
	"sort"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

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

func Test_CommodityParseErrorsAndLocation(t *testing.T) {
	assert.Equal(t, (&Commodity{Id: "X"}).Location(), "")

	// Unrecognized directive returns error
	p := NewParser(strings.NewReader("commodity BAD\n  unknown foo\n"))
	_, err := p.Next("bad.coin")
	assert.True(t, err != nil)
}

func Test_CommodityCurrencies(t *testing.T) {
	cad := &Commodity{Id: "CAD", Decimals: 2}
	usd := &Commodity{Id: "USD", Decimals: 2}
	eur := &Commodity{Id: "EUR", Decimals: 2}
	shrs := &Commodity{Id: "SHRS", Decimals: 4}

	assert.Equal(t, len(shrs.Currencies()), 0)

	shrs.AddPrice(&Price{Commodity: shrs, Currency: cad, Value: MustParseAmount("10.00", cad)})
	shrs.AddPrice(&Price{Commodity: shrs, Currency: cad, Value: MustParseAmount("11.00", cad)})
	shrs.AddPrice(&Price{Commodity: shrs, Currency: usd, Value: MustParseAmount("8.00", usd)})
	shrs.AddPrice(&Price{Commodity: shrs, Currency: eur, Value: MustParseAmount("7.00", eur)})

	var ids []string
	for _, c := range shrs.Currencies() {
		ids = append(ids, c.Id)
	}
	sort.Strings(ids)
	assert.EqualStrings(t, ids, "CAD", "EUR", "USD")
}
