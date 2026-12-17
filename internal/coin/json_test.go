package coin

import (
	"encoding/json"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func unmarshalMap(t *testing.T, data []byte) map[string]interface{} {
	t.Helper()
	var m map[string]interface{}
	assert.NoError(t, json.Unmarshal(data, &m))
	return m
}

// Happy-path MarshalJSON coverage lives in tests/cmd/dump/*.test;
// these tests cover in-memory edge cases (empty Location, GnuCash Code, nil Balance, nil Journal globals).
func Test_MarshalJSONEdgeCases(t *testing.T) {
	c0 := &Commodity{Id: "BND", Decimals: 0, Code: "MF-BND"}
	data, err := json.Marshal(MustParseAmount("42", c0))
	assert.NoError(t, err)
	assert.Equal(t, string(data), `"42 BND"`)

	// In-memory Commodity with Code and no file location
	data, err = json.Marshal(c0)
	assert.NoError(t, err)
	cm := unmarshalMap(t, data)
	assert.Equal(t, cm["code"], "MF-BND")
	_, hasLoc := cm["location"]
	assert.False(t, hasLoc)

	// In-memory Price with no file location
	cad := &Commodity{Id: "CAD", Decimals: 2}
	data, err = json.Marshal(&Price{Commodity: c0, Currency: cad, Value: MustParseAmount("10.00", cad), Time: MustParseDate("2020/05/15")})
	assert.NoError(t, err)
	pm := unmarshalMap(t, data)
	_, hasLoc = pm["location"]
	assert.False(t, hasLoc)

	// In-memory Account with Code and no file location
	acct := &Account{Name: "Bank", FullName: "Assets:Bank", Commodity: cad, Code: "1010"}
	data, err = json.Marshal(acct)
	assert.NoError(t, err)
	am := unmarshalMap(t, data)
	assert.Equal(t, am["code"], "1010")
	_, hasLoc = am["location"]
	assert.False(t, hasLoc)

	// Posting without computed Balance and Transaction without file location
	p := &Posting{Account: acct, Quantity: MustParseAmount("-25.00", cad)}
	data, err = json.Marshal(p)
	assert.NoError(t, err)
	postMap := unmarshalMap(t, data)
	_, hasBal := postMap["balance"]
	assert.False(t, hasBal)

	data, err = json.Marshal(&Transaction{Description: "Coffee", Posted: MustParseDate("2020/03/10"), Postings: []*Posting{p}})
	assert.NoError(t, err)
	tm := unmarshalMap(t, data)
	_, hasLoc = tm["location"]
	assert.False(t, hasLoc)
}

func Test_CurrentJournalNormalizesNilGlobals(t *testing.T) {
	withCleanJournal(t)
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
