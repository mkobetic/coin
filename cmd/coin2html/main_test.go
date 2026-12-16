package main

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"strings"
	"testing"

	"github.com/mkobetic/coin"
	"github.com/mkobetic/coin/assert"
)

func extractScriptJSON(t *testing.T, html, id string) []byte {
	t.Helper()
	re := regexp.MustCompile(`(?s)<script type="application/json" data-encoding="gzip\+base64" id="` + id + `">\n(.*?)\n</script>`)
	m := re.FindStringSubmatch(html)
	assert.True(t, len(m) == 2, "missing compressed script block %s", id)
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(m[1]))
	assert.NoError(t, err)
	gz, err := gzip.NewReader(bytes.NewReader(raw))
	assert.NoError(t, err)
	defer gz.Close()
	data, err := io.ReadAll(gz)
	assert.NoError(t, err)
	return data
}

func TestWriteHTML(t *testing.T) {
	t.Cleanup(coin.Reset)
	coin.Reset()

	coin.Load(strings.NewReader(`
commodity CAD
  note Canadian Dollar
  format 1,000.00 CAD
  default

commodity USD
  note US Dollar
  format 1,000.00 USD

P 2020/01/05 USD 1.30 CAD

account Assets:Bank
  note Checking
  commodity CAD

account Expenses:Food
  commodity CAD

2020/01/10 (101) Grocery Store ; #cat:food
  Expenses:Food  42.50 CAD
  Assets:Bank   -42.50 CAD = -42.50 CAD
`), "sample.coin")
	coin.ResolveAll()

	var htmlBuf, logBuf bytes.Buffer
	writeHTML(&htmlBuf, &logBuf)
	html := htmlBuf.String()

	assert.True(t, strings.HasPrefix(html, "<!DOCTYPE html>\n<html lang=\"en\">\n"))
	assert.True(t, strings.Contains(html, "<title>COIN</title>"))
	assert.True(t, strings.Contains(html, "<style>\n"+stylesCSS+"\n</style>\n</head>"))
	assert.True(t, strings.Contains(html, htmlBody))
	assert.True(t, strings.Contains(html, "<script>\n"+appJS+"\n</script>"))
	assert.False(t, strings.Contains(appJS, "</script>"), "bundled JS must not contain literal </script>")
	assert.True(t, strings.HasSuffix(html, "</body>\n</html>\n"))

	// Verify embedded JSON blocks match the Go -> JS viewer contract
	var commodities map[string]map[string]interface{}
	assert.NoError(t, json.Unmarshal(extractScriptJSON(t, html, "importedCommodities"), &commodities))
	assert.Equal(t, len(commodities), 2)
	assert.Equal(t, commodities["CAD"]["id"], "CAD")
	assert.Equal(t, commodities["USD"]["decimals"], float64(2))

	var prices []map[string]interface{}
	assert.NoError(t, json.Unmarshal(extractScriptJSON(t, html, "importedPrices"), &prices))
	assert.Equal(t, len(prices), 1)
	assert.Equal(t, prices[0]["commodity"], "USD")
	assert.Equal(t, prices[0]["currency"], "CAD")
	assert.Equal(t, prices[0]["value"], "1.30 CAD")

	var accounts map[string]map[string]interface{}
	assert.NoError(t, json.Unmarshal(extractScriptJSON(t, html, "importedAccounts"), &accounts))
	assert.NotNil(t, accounts["Assets:Bank"])
	assert.Equal(t, accounts["Assets:Bank"]["parent"], "Assets")
	assert.Equal(t, accounts["Assets:Bank"]["commodity"], "CAD")

	var transactions []map[string]interface{}
	assert.NoError(t, json.Unmarshal(extractScriptJSON(t, html, "importedTransactions"), &transactions))
	assert.Equal(t, len(transactions), 1)
	assert.Equal(t, transactions[0]["description"], "Grocery Store")
	assert.Equal(t, transactions[0]["code"], "101")
	assert.Equal(t, transactions[0]["posted"], "2020/01/10")

	// Verify stderr summary log
	log := logBuf.String()
	assert.True(t, strings.Contains(log, "Commodities: 2\n"))
	assert.True(t, strings.Contains(log, "Prices: 1\n"))
	assert.True(t, strings.Contains(log, "Transactions: 1\n"))
}

type failWriter struct{}

func (failWriter) Write([]byte) (int, error) { return 0, errors.New("write failed") }

func TestWriteHTMLEncodeErrorsLogged(t *testing.T) {
	t.Cleanup(coin.Reset)
	coin.Reset()
	coin.Commodities["CAD"] = &coin.Commodity{Id: "CAD", Decimals: 2}

	var logBuf bytes.Buffer
	writeHTML(failWriter{}, &logBuf)
	assert.True(t, strings.Contains(logBuf.String(), "write failed"))
}
