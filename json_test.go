package coin

import (
	"encoding/json"
	"testing"

	"github.com/mkobetic/coin/assert"
)

func unmarshalMap(t *testing.T, data []byte) map[string]interface{} {
	t.Helper()
	var m map[string]interface{}
	assert.NoError(t, json.Unmarshal(data, &m))
	return m
}

func Test_AmountMarshalJSON(t *testing.T) {
	c := &Commodity{Id: "CAD", Decimals: 2}
	amt := MustParseAmount("-1234.50", c)
	data, err := json.Marshal(amt)
	assert.NoError(t, err)
	assert.Equal(t, string(data), `"-1234.50 CAD"`)

	c0 := &Commodity{Id: "BND", Decimals: 0}
	amt0 := MustParseAmount("42", c0)
	data, err = json.Marshal(amt0)
	assert.NoError(t, err)
	assert.Equal(t, string(data), `"42 BND"`)
}

func Test_CommodityMarshalJSON(t *testing.T) {
	minimal := &Commodity{Id: "CAD", Name: "Canadian Dollar", Decimals: 2}
	data, err := json.Marshal(minimal)
	assert.NoError(t, err)
	m := unmarshalMap(t, data)
	assert.Equal(t, m["id"], "CAD")
	assert.Equal(t, m["name"], "Canadian Dollar")
	assert.Equal(t, m["decimals"], float64(2))
	_, hasLoc := m["location"]
	_, hasCode := m["code"]
	assert.False(t, hasLoc)
	assert.False(t, hasCode)

	full := &Commodity{
		Id:       "NBC814",
		Name:     "Index Fund",
		Decimals: 4,
		Code:     "MF-814",
		NoMarket: true,
		Symbol:   "NBC814.TO",
		file:     "commodities.coin",
		line:     10,
	}
	data, err = json.Marshal(full)
	assert.NoError(t, err)
	m = unmarshalMap(t, data)
	assert.Equal(t, m["id"], "NBC814")
	assert.Equal(t, m["code"], "MF-814")
	assert.Equal(t, m["nomarket"], true)
	assert.Equal(t, m["symbol"], "NBC814.TO")
	assert.Equal(t, m["location"], "commodities.coin:10")
}

func Test_PriceMarshalJSON(t *testing.T) {
	cad := &Commodity{Id: "CAD", Decimals: 2}
	usd := &Commodity{Id: "USD", Decimals: 2}

	minimal := &Price{
		Commodity: usd,
		Currency:  cad,
		Value:     MustParseAmount("1.35", cad),
		Time:      MustParseDate("2020/05/15"),
	}
	data, err := json.Marshal(minimal)
	assert.NoError(t, err)
	m := unmarshalMap(t, data)
	assert.Equal(t, m["time"], "2020/05/15")
	assert.Equal(t, m["commodity"], "USD")
	assert.Equal(t, m["currency"], "CAD")
	assert.Equal(t, m["value"], "1.35 CAD")
	_, hasLoc := m["location"]
	assert.False(t, hasLoc)

	withLoc := &Price{
		Commodity: usd,
		Currency:  cad,
		Value:     MustParseAmount("1.36", cad),
		Time:      MustParseDate("2020/05/16"),
		file:      "prices.coin",
		line:      7,
	}
	data, err = json.Marshal(withLoc)
	assert.NoError(t, err)
	m = unmarshalMap(t, data)
	assert.Equal(t, m["location"], "prices.coin:7")
}

func Test_AccountMarshalJSON(t *testing.T) {
	cad := &Commodity{Id: "CAD", Decimals: 2}
	parent := &Account{Name: "Assets", FullName: "Assets", Commodity: cad}

	minimal := &Account{
		Name:      "Assets",
		FullName:  "Assets",
		Commodity: cad,
	}
	data, err := json.Marshal(minimal)
	assert.NoError(t, err)
	m := unmarshalMap(t, data)
	assert.Equal(t, m["name"], "Assets")
	assert.Equal(t, m["fullName"], "Assets")
	assert.Equal(t, m["commodity"], "CAD")
	for _, opt := range []string{"location", "closed", "code", "parent"} {
		_, ok := m[opt]
		assert.False(t, ok, "unexpected field %s", opt)
	}

	full := &Account{
		Name:        "Checking",
		FullName:    "Assets:Checking",
		Description: "Primary checking",
		Commodity:   cad,
		Parent:      parent,
		Closed:      MustParseDate("2021/12/31"),
		Code:        "1010",
		file:        "accounts.coin",
		line:        12,
	}
	data, err = json.Marshal(full)
	assert.NoError(t, err)
	m = unmarshalMap(t, data)
	assert.Equal(t, m["name"], "Checking")
	assert.Equal(t, m["fullName"], "Assets:Checking")
	assert.Equal(t, m["description"], "Primary checking")
	assert.Equal(t, m["parent"], "Assets")
	assert.Equal(t, m["closed"], "2021/12/31")
	assert.Equal(t, m["code"], "1010")
	assert.Equal(t, m["location"], "accounts.coin:12")
}

func Test_PostingAndTransactionMarshalJSON(t *testing.T) {
	cad := &Commodity{Id: "CAD", Decimals: 2}
	a1 := &Account{Name: "Bank", FullName: "Assets:Bank", Commodity: cad}
	a2 := &Account{Name: "Food", FullName: "Expenses:Food", Commodity: cad}

	pMin := &Posting{
		Account:  a1,
		Quantity: MustParseAmount("-25.00", cad),
	}
	data, err := json.Marshal(pMin)
	assert.NoError(t, err)
	pm := unmarshalMap(t, data)
	assert.Equal(t, pm["account"], "Assets:Bank")
	assert.Equal(t, pm["quantity"], "-25.00 CAD")
	for _, opt := range []string{"balance", "balance_asserted", "notes", "tags"} {
		_, ok := pm[opt]
		assert.False(t, ok, "unexpected field %s", opt)
	}

	pFull := &Posting{
		Account:         a2,
		Quantity:        MustParseAmount("25.00", cad),
		Balance:         MustParseAmount("100.00", cad),
		BalanceAsserted: true,
		Notes:           []string{"groceries #cat:food"},
		Tags:            ParseTags("groceries #cat:food"),
	}
	data, err = json.Marshal(pFull)
	assert.NoError(t, err)
	pm = unmarshalMap(t, data)
	assert.Equal(t, pm["account"], "Expenses:Food")
	assert.Equal(t, pm["quantity"], "25.00 CAD")
	assert.Equal(t, pm["balance"], "100.00 CAD")
	assert.Equal(t, pm["balance_asserted"], true)
	assert.NotNil(t, pm["notes"])
	assert.NotNil(t, pm["tags"])

	// Minimal transaction
	tMin := &Transaction{
		Description: "Coffee",
		Posted:      MustParseDate("2020/03/10"),
		Postings:    []*Posting{pMin},
	}
	data, err = json.Marshal(tMin)
	assert.NoError(t, err)
	tm := unmarshalMap(t, data)
	assert.Equal(t, tm["description"], "Coffee")
	assert.Equal(t, tm["posted"], "2020/03/10")
	for _, opt := range []string{"location", "notes", "code", "tags"} {
		_, ok := tm[opt]
		assert.False(t, ok, "unexpected field %s", opt)
	}

	// Full transaction
	tFull := &Transaction{
		Description: "Grocery Store",
		Posted:      MustParseDate("2020/03/11"),
		Code:        "CHK101",
		Notes:       []string{"weekly #trip:home"},
		Tags:        ParseTags("weekly #trip:home"),
		Postings:    []*Posting{pMin, pFull},
		file:        "2020.coin",
		line:        25,
	}
	data, err = json.Marshal(tFull)
	assert.NoError(t, err)
	tm = unmarshalMap(t, data)
	assert.Equal(t, tm["description"], "Grocery Store")
	assert.Equal(t, tm["posted"], "2020/03/11")
	assert.Equal(t, tm["code"], "CHK101")
	assert.Equal(t, tm["location"], "2020.coin:25")
	assert.NotNil(t, tm["notes"])
	assert.NotNil(t, tm["tags"])
	postings, ok := tm["postings"].([]interface{})
	assert.True(t, ok)
	assert.Equal(t, len(postings), 2)
}

func Test_CurrentJournalNormalizesNilGlobals(t *testing.T) {
	withCleanLedger(t)
	Commodities = nil
	Prices = nil
	AccountsByName = nil
	Transactions = nil

	j := CurrentJournal()
	assert.NotNil(t, j.Commodities)
	assert.NotNil(t, j.Prices)
	assert.NotNil(t, j.Accounts)
	assert.NotNil(t, j.Transactions)

	data, err := json.Marshal(j)
	assert.NoError(t, err)
	assert.Equal(t, string(data), `{"commodities":{},"prices":[],"accounts":{},"transactions":[]}`)
}
