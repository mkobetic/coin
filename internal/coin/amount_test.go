package coin

import (
	"bytes"
	"fmt"
	"math/big"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

var cad, usd *Commodity

func init() {
	Commodities["CAD"] = &Commodity{Id: "CAD", Decimals: 2}
	Commodities["USD"] = &Commodity{Id: "USD", Decimals: 2}
	cad = DefaultCommodity()
	usd = Commodities["USD"]
}

func Test_ParseAmount(t *testing.T) {
	for i, fix := range []struct {
		in, out string
	}{
		{"10", "10.00"},
		{"-50.01", "-50.01"},
		{"0.011", "0.01"},
		{"-100.00", "-100.00"},
		{"1,000", "1000.00"},
		{"-1,234.56", "-1234.56"},
		{"1,234,567.891", "1234567.89"},
	} {
		amt, err := parseAmount(fix.in, cad)
		assert.NoError(t, err)
		res := fmt.Sprintf("%a", amt)
		assert.Equal(t, res, fix.out, "%d. not equal", i)
	}
}

func Test_AmountWidth(t *testing.T) {
	for i, fix := range []struct {
		amt             string
		decimals, width int
		thousandSep     bool
	}{
		{"0.09", 2, 4, false},
		{"-0.09", 2, 5, false},
		{"999.99", 2, 6, true},
		{"1000.00", 2, 8, true},
		{"-1000.00", 2, 9, true},
		{"1234567.89", 2, 12, true},
	} {
		amt, err := parseAmount(fix.amt, cad)
		assert.NoError(t, err)
		width := amt.Width(fix.decimals)
		if fix.thousandSep {
			width = amt.WidthWithDelimiters(fix.decimals)
		}
		assert.Equal(t, width, fix.width, "%d. not equal", i)
	}
}

func Test_AmountIsEqual(t *testing.T) {
	amt1, err := parseAmount("12.33", cad)
	assert.NoError(t, err)
	amt2, err := parseAmount("12.33", usd)
	assert.NoError(t, err)
	assert.True(t, amt1.IsEqual(amt2))
	assert.True(t, amt1.Commodity != amt2.Commodity)
}

func Test_FormatWidthAmount(t *testing.T) {
	for i, fix := range []struct {
		amt             string
		width, decimals int
		verb            string
		out             string
	}{
		{"10", 5, 0, "%*.*f", "   10"},
		{"-50.01", 10, 2, "%*.*f", "    -50.01"},
		{"0.001", 2, 3, "%*.*f", "0.000"},
		{"1000", 9, 2, "%*.*d", " 1,000.00"},
		{"-1234567.89", 13, 2, "%*.*d", "-1,234,567.89"},
		{"123456", 7, 0, "%*.*d", "123,456"},
	} {
		amt, err := parseAmount(fix.amt, cad)
		assert.NoError(t, err)
		res := fmt.Sprintf(fix.verb, fix.width, fix.decimals, amt)
		assert.Equal(t, res, fix.out, "%d. not equal", i)
	}
}

func Test_AmountAddIn(t *testing.T) {
	for i, fix := range []struct {
		a, b, c string
	}{
		{"100.0", "500.00", "600.00"},
		{"100.00", "-50.0", "50.00"},
		{"-100.00", "50", "-50.00"},
	} {
		a := MustParseAmount(fix.a, cad)
		b := MustParseAmount(fix.b, cad)
		err := a.AddIn(b)
		assert.NoError(t, err)
		c := fmt.Sprintf("%a", a)
		assert.Equal(t, c, fix.c, "%d. not equal", i)
	}
}

func Test_AmountTimes(t *testing.T) {
	for i, fix := range []struct {
		a, b, c string
	}{
		{"100.0", "50.00", "5000.00"},
		{"100.00", "-50.0", "-5000.00"},
		{"-100.00", "50", "-5000.00"},
	} {
		a := MustParseAmount(fix.a, cad)
		b := MustParseAmount(fix.b, cad)
		c := a.Times(b)
		cc := fmt.Sprintf("%a", c)
		assert.Equal(t, cc, fix.c, "%d. not equal", i)
	}
}

func Test_NewAmountFracDec(t *testing.T) {
	for i, fix := range []struct {
		a, b, c string
	}{
		{"-704", "1", "-704.00"},
		{"-2853", "25", "-114.12"},
		{"-2709", "50", "-54.18"},
		{"-9633", "100", "-96.33"},
		{"-332", "5", "-66.40"},
		{"-1063", "10", "-106.30"},
		{"105276", "25", "4211.04"},
		{"200", "1", "200.00"},
	} {
		a := mustParseBigInt(fix.a)
		b := mustParseBigInt(fix.b)
		c := NewAmountFrac(a, b, cad)
		cc := fmt.Sprintf("%a", c)
		assert.Equal(t, cc, fix.c, "%d. not equal", i)
	}
}

func mustParseBigInt(s string) *big.Int {
	i := new(big.Int)
	i.SetString(s, 10)
	return i
}

func Test_AmountHelpersAndFormatting(t *testing.T) {
	c2 := &Commodity{Id: "CAD", Decimals: 2}
	c4 := &Commodity{Id: "NBC814", Decimals: 4}

	// NewZeroAmount & IsZero (including nil)
	var nilAmt *Amount
	assert.True(t, nilAmt.IsZero())
	z := NewZeroAmount(c2)
	assert.True(t, z.IsZero())
	assert.Equal(t, z.String(), "0.00")

	// Copy & Negated do not alias underlying big.Int
	a := MustParseAmount("12.50", c2)
	cp := a.Copy()
	neg := a.Negated()
	assert.True(t, cp.IsEqual(a))
	assert.Equal(t, neg.String(), "-12.50")
	assert.NoError(t, cp.AddIn(MustParseAmount("1.00", c2)))
	assert.Equal(t, a.String(), "12.50")
	assert.Equal(t, cp.String(), "13.50")

	// Comparisons & magnitude
	small := MustParseAmount("-5.00", c2)
	bigNeg := MustParseAmount("-20.00", c2)
	assert.True(t, bigNeg.IsLessThan(small))
	assert.True(t, small.IsMoreThan(bigNeg))
	assert.True(t, bigNeg.IsBigger(a))
	assert.True(t, small.IsSmaller(a))
	assert.Equal(t, bigNeg.Magnitude().Int64(), int64(2000))

	// Format flags: %#v, space flag, left-align flag
	assert.Equal(t, fmt.Sprintf("%#v", a), "1250/(10^2) CAD")
	assert.Equal(t, fmt.Sprintf("% a", a), " 12.50")
	assert.Equal(t, fmt.Sprintf("% a", small), "-5.00")
	assert.Equal(t, fmt.Sprintf("%-8a", a), "12.50   ")

	// Write (ledger=false and ledger=true)
	a4 := MustParseAmount("1.2345", c4)
	var buf bytes.Buffer
	assert.NoError(t, a4.Write(&buf, false))
	assert.Equal(t, buf.String(), "1.2345 NBC814")
	buf.Reset()
	assert.NoError(t, a4.Write(&buf, true))
	assert.Equal(t, buf.String(), `1.2345 "NBC814"`)
}

func Test_AmountAddInCrossCommodityAndDecimals(t *testing.T) {
	c2 := &Commodity{Id: "CAD", Decimals: 2}
	c4 := &Commodity{Id: "SHRS", Decimals: 4}
	cOther := &Commodity{Id: "EUR", Decimals: 2}

	// adjustedTo scaling up (2 -> 4) and scaling down (4 -> 2)
	a2 := MustParseAmount("1.25", c2)
	a4 := MustParseAmount("2.3456", c4)
	assert.Equal(t, a2.adjustedTo(a4).Int64(), int64(12500))
	assert.Equal(t, a4.adjustedTo(a2).Int64(), int64(234))

	// AddIn across commodities via price conversion
	c4.AddPrice(&Price{Commodity: c4, Currency: c2, Value: MustParseAmount("2.00", c2)})
	total := MustParseAmount("10.00", c2)
	assert.NoError(t, total.AddIn(MustParseAmount("3.0000", c4)))
	assert.Equal(t, total.String(), "16.00")

	// AddIn across commodities with no conversion path returns error
	err := total.AddIn(MustParseAmount("5.00", cOther))
	assert.True(t, err != nil)
}

func Test_ParseAmountErrors(t *testing.T) {
	c2 := &Commodity{Id: "CAD", Decimals: 2}
	for _, bad := range []string{"abc", "1.2.3", "1.abc"} {
		_, err := parseAmount(bad, c2)
		assert.True(t, err != nil, "expected parseAmount(%q) error", bad)
	}
	defer func() {
		if r := recover(); r == nil {
			t.Errorf("MustParseAmount should have panicked on invalid input")
		}
	}()
	MustParseAmount("1.2.3", c2)
}
