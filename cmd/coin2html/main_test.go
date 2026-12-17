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

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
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

	// Verify embedded JSON block matches the Go -> JS viewer Journal contract
	var journal struct {
		Commodities  map[string]map[string]interface{} `json:"commodities"`
		Prices       []map[string]interface{}          `json:"prices"`
		Accounts     map[string]map[string]interface{} `json:"accounts"`
		Transactions []map[string]interface{}          `json:"transactions"`
	}
	assert.NoError(t, json.Unmarshal(extractScriptJSON(t, html, "importedJournal"), &journal))

	assert.Equal(t, len(journal.Commodities), 2)
	assert.Equal(t, journal.Commodities["CAD"]["id"], "CAD")
	assert.Equal(t, journal.Commodities["USD"]["decimals"], float64(2))

	assert.Equal(t, len(journal.Prices), 1)
	assert.Equal(t, journal.Prices[0]["commodity"], "USD")
	assert.Equal(t, journal.Prices[0]["currency"], "CAD")
	assert.Equal(t, journal.Prices[0]["value"], "1.30 CAD")

	assert.NotNil(t, journal.Accounts["Assets:Bank"])
	assert.Equal(t, journal.Accounts["Assets:Bank"]["description"], "Checking")
	assert.Equal(t, journal.Accounts["Assets:Bank"]["parent"], "Assets")
	assert.Equal(t, journal.Accounts["Assets:Bank"]["commodity"], "CAD")

	assert.Equal(t, len(journal.Transactions), 1)
	assert.Equal(t, journal.Transactions[0]["description"], "Grocery Store")
	assert.Equal(t, journal.Transactions[0]["code"], "101")
	assert.Equal(t, journal.Transactions[0]["posted"], "2020/01/10")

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
