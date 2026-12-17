package main

import (
	"bytes"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

var rules *Rules

func init() {
	coin.DefaultCommodityId = "USD"

	r := strings.NewReader(`
commodity USD
commodity CAD
commodity VXF
  format 1.000 VXF
  symbol VXF
commodity VAB
  format 1 VAB
commodity VCN
  format 1 VCN
commodity BND
  format 1 BND
commodity XBAL
  format 1 XBAL
account Assets:Investments:XXX
account Assets:Investments:XXX:VXF
  commodity VXF
account Assets:Investments:XXX:USD
  commodity USD
account Assets:Investments:BBB
account Assets:Investments:BBB:CAD
  commodity CAD
account Assets:Investments:BBB:VAB
  commodity VAB
account Assets:Investments:BBB:BND
  commodity BND
account Assets:Investments:BBB:VCN
  commodity VCN
account Assets:Investments:BBB:XBAL
  commodity XBAL
account Expenses:Fees
account Income:Dividends
account Income:Interest
  commodity CAD
`)
	coin.Load(r, "")
	coin.ResolveAccounts()

	rules = ReadRules(strings.NewReader(`src 1
  account 0
  description 4
  date 1
  amount 7
  amount 3 "-$1" VALUE = \s+([\d\.\-]+)
  symbol 2
  quantity 5
  note 3
bbb 3
  account "BBB"
  activity 1
  date 0 "$1/$2/$3" (\d\d\d\d)-(\d\d)-(\d\d)
  amount 7
  currency 8
  symbol_ref 3
  quantity_ref 4
  description "${activity} ${quantity_ref} ${symbol_ref} in ${currency}"
  symbol "${symbol_ref}" activity Buy|Sell
  quantity "${quantity_ref}" activity Buy|Sell
---
XXX Assets:Investments:XXX
  Expenses:Fees Fee|HST
  Income:Dividends DRIP
  Assets:Investments:XXX Sold|Bought
BBB Assets:Investments:BBB
  Income:Interest Interest
  Income:Dividends Dividend
  Assets:Investments:BBB Sell|Buy

`))
}

const sample1 = `
Account number,Trade date,Symbol,Description,Operation,Quantity,Price,Net amount
XXX,2019/09/10,VXF,"blah blah VALUE =      1630.59",DRIP,123.999,,
XXX,2019/10/10,VXF,whatever,Sold,5148.219,13.150,67689.08
XXX,2019/10/30,,MGMT FEE,Fee,0.00,,-12.40
`

func Test_Sample1(t *testing.T) {
	r := strings.NewReader(sample1)
	txs := readTransactions(r, rules.sources["src"], rules)
	for i, exp := range []string{
		// symbol=VXF, quantity=123.999, amount=1630.59
		`2019/09/10 DRIP ; blah blah VALUE = 1630.59
  Assets:Investments:XXX:VXF   123.999 VXF
  Income:Dividends            -1630.59 USD
`,
		`2019/10/10 Sold ; whatever
  Assets:Investments:XXX:USD   67689.08 USD
  Assets:Investments:XXX:VXF  -5148.219 VXF
`,
		`2019/10/30 Fee ; MGMT FEE
  Expenses:Fees                12.40 USD
  Assets:Investments:XXX:USD  -12.40 USD
`,
	} {
		got := txs[i].String()
		assert.Equal(t, got, exp)
	}
}

const sample2 = `
Transaction Type=All,Product Type=All,Symbol=,From=2021-12-01,To=2022-01-01
Date,Activity Description,Description,Symbol,Quantity,Price,Currency,Total Amount,Currency
----------------,---------------,--------------------,-----------,------,--------,-----,--------,------------
2021-12-16,Buy,ISHARES CORE BAL ETF PORT INDE,XBAL,151.,27.60,CDN,-4181.00,CAD
2021-12-08,Interest,VANGUARD CDN AGGREGATE BD INDE,VAB,230.,,,12.57,CAD
2021-12-09,Sell,VANGUARD TOTAL BD MKT ETF,BND,-50,,,4269.56,USD
2021-12-09,Sell,VANGUARD FTSE CDA ALL CAP INDE,VCN,-55,42.91,CDN,2360.05,CAD
2021-12-06,Dividend,VANGUARD TOTAL BD MKT ETF,BND,500,,,67.46,USD
`

func Test_Sample2(t *testing.T) {
	r := strings.NewReader(sample2)
	txs := readTransactions(r, rules.sources["bbb"], rules)
	for i, exp := range []string{
		`2021/12/16 Buy 151. XBAL in CAD
  Assets:Investments:BBB:XBAL       151 XBAL
  Assets:Investments:BBB:CAD   -4181.00 CAD
`,
		`2021/12/08 Interest 230. VAB in CAD
  Assets:Investments:BBB:CAD   12.57 CAD
  Income:Interest             -12.57 CAD
`,
		`2021/12/09 Sell -50 BND in USD
  Assets:Investments:BBB      4269.56 USD
  Assets:Investments:BBB:BND      -50 BND
`,
		`2021/12/09 Sell -55 VCN in CAD
  Assets:Investments:BBB:CAD  2360.05 CAD
  Assets:Investments:BBB:VCN      -55 VCN
`,
		`2021/12/06 Dividend 500 BND in USD
  Assets:Investments:BBB   67.46 USD
  Income:Dividends        -67.46 USD
`,
	} {
		got := txs[i].String()
		assert.Equal(t, got, exp)
	}
}

func Test_ParseFields(t *testing.T) {
	fields := parseFields("0,1,2,3,4,5,6,7")
	assert.Equal(t, len(fields), len(labels))
	row := []string{"XXX", "Coffee", "2020/01/01", "-5.00", "USD", "", "", "my note"}
	assert.Equal(t, fields["account"].Value(row, fields), "XXX")
	assert.Equal(t, fields["description"].Value(row, fields), "Coffee")
	assert.Equal(t, fields["note"].Value(row, fields), "my note")

	expectCheckExit := func(fn func()) {
		t.Helper()
		exited := false
		var buf bytes.Buffer
		origOut, origExit := check.Output, check.Exit
		check.Output = &buf
		check.Exit = func(int) { exited = true; panic("exit") }
		defer func() {
			check.Output, check.Exit = origOut, origExit
		}()
		func() {
			defer func() { _ = recover() }()
			fn()
		}()
		assert.True(t, exited, "expected check.Exit to be called")
	}

	// Wrong number of columns
	expectCheckExit(func() { parseFields("0,1,2") })
	// Non-integer column index
	expectCheckExit(func() { parseFields("0,1,2,abc,4,5,6,7") })
}

func Test_TransactionFromEdgeCases(t *testing.T) {
	// Register a commodity with distinct Symbol for CommoditiesBySymbol lookup
	coin.CommoditiesBySymbol["VXF.TO"] = coin.Commodities["VXF"]
	coin.CommoditiesBySymbol["US$"] = coin.Commodities["USD"]
	t.Cleanup(func() {
		delete(coin.CommoditiesBySymbol, "VXF.TO")
		delete(coin.CommoditiesBySymbol, "US$")
	})

	localRules := ReadRules(strings.NewReader(`edge 0
  account 0
  description 1
  date 2
  amount 3
  currency 4
  symbol 5
  quantity 6
  note 7
---
XXX Assets:Investments:XXX
  -- DROPME
  Income:Dividends DIV
  Assets:Investments:XXX BUY
`))

	src := localRules.sources["edge"]

	// Rule with -- drops transaction (returns nil)
	txs := readTransactions(strings.NewReader("XXX,DROPME,2020/01/01,10.00,USD,,,\n"), src, localRules)
	assert.Equal(t, len(txs), 0)

	// Symbol present with empty quantity falls back to t.Post; currency resolved via CommoditiesBySymbol
	txs = readTransactions(strings.NewReader("XXX,DIV,2020/01/02,25.00,US$,VXF.TO,,\n"), src, localRules)
	assert.Equal(t, len(txs), 1)
	assert.Equal(t, txs[0].Postings[0].Account.FullName, "Assets:Investments:XXX:USD")
	assert.Equal(t, txs[0].Postings[1].Account.FullName, "Income:Dividends")

	// Symbol resolved via CommoditiesBySymbol with same-sign quantity/amount negates quantity
	txs = readTransactions(strings.NewReader("XXX,BUY,2020/01/03,500.00,USD,VXF.TO,10.000,\n"), src, localRules)
	assert.Equal(t, len(txs), 1)
	assert.True(t, strings.Contains(txs[0].String(), "-10.000 VXF"))
	assert.True(t, strings.Contains(txs[0].String(), "500.00 USD"))
}
