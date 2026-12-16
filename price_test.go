package coin

import (
	"bytes"
	"fmt"
	"strings"
	"testing"

	"github.com/mkobetic/coin/assert"
)

func init() {
	Commodities["TDB162"] = &Commodity{Id: "TDB162", Decimals: 4}
}

func Test_ParsePrice(t *testing.T) {
	r := strings.NewReader(`
P 1988/06/29 TDB162 9.69 CAD
P 1988/07/28 TDB162 9.58 CAD
P 1988/08/30 TDB162 1,009.45 CAD
`)
	p := NewParser(r)
	i, err := p.Next("")
	assert.NoError(t, err)
	pr, ok := i.(*Price)
	assert.Equal(t, ok, true)
	assert.Equal(t, pr.CommodityId, "TDB162")
	assert.Equal(t, pr.currencyId, "CAD")
	assert.Equal(t, pr.Time.Format(DateFormat), "1988/06/29")
	assert.Equal(t, fmt.Sprintf("%a", pr.Value), "9.69")

	i, err = p.Next("")
	assert.NoError(t, err)
	pr, ok = i.(*Price)
	assert.Equal(t, ok, true)
	assert.Equal(t, pr.CommodityId, "TDB162")
	assert.Equal(t, pr.currencyId, "CAD")
	assert.Equal(t, pr.Time.Format(DateFormat), "1988/07/28")
	assert.Equal(t, fmt.Sprintf("%a", pr.Value), "9.58")

	i, err = p.Next("")
	assert.NoError(t, err)
	pr, ok = i.(*Price)
	assert.Equal(t, ok, true)
	assert.Equal(t, pr.CommodityId, "TDB162")
	assert.Equal(t, pr.currencyId, "CAD")
	assert.Equal(t, pr.Time.Format(DateFormat), "1988/08/30")
	assert.Equal(t, fmt.Sprintf("%a", pr.Value), "1009.45")
}

func Test_PriceWriteRoundTripAndErrors(t *testing.T) {
	cFund := &Commodity{Id: "TDB162", Decimals: 4}
	cCAD := &Commodity{Id: "CAD", Decimals: 2}
	pr := &Price{
		Commodity:   cFund,
		Currency:    cCAD,
		Value:       MustParseAmount("12.34", cCAD),
		Time:        MustParseDate("2020/07/15"),
		CommodityId: "TDB162",
		currencyId:  "CAD",
	}

	assert.Equal(t, pr.Location(), "")
	pr.file = "prices.coin"
	pr.line = 9
	assert.Equal(t, pr.Location(), "prices.coin:9")
	assert.Equal(t, pr.String(), "P 2020/07/15 TDB162 12.34 CAD\n")

	// Write with ledger=false and re-parse
	var buf bytes.Buffer
	assert.NoError(t, pr.Write(&buf, false))
	p := NewParser(&buf)
	i, err := p.Next("prices.coin")
	assert.NoError(t, err)
	got := i.(*Price)
	assert.Equal(t, got.CommodityId, "TDB162")
	assert.Equal(t, got.currencyId, "CAD")
	assert.Equal(t, got.Time.Format(DateFormat), "2020/07/15")
	assert.Equal(t, fmt.Sprintf("%a", got.Value), "12.34")

	// Write with ledger=true quotes commodity containing digits
	buf.Reset()
	assert.NoError(t, pr.Write(&buf, true))
	assert.Equal(t, buf.String(), "P 2020/07/15 \"TDB162\" 12.34 CAD\n")

	// Invalid price line returns error
	_, err = NewParser(strings.NewReader("P not-a-price\n")).Next("bad.prices")
	assert.True(t, err != nil)
}
