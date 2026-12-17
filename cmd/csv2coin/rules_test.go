package main

import (
	"bufio"
	"bytes"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func Test_Source(t *testing.T) {
	s := bufio.NewScanner(strings.NewReader(`mybank 1
  account "XXX"
  description 2
  date 1
  amount 3
  amount 4 "-$1" VALUE = \s*([\d\.]+)\s*
  note 4
mybrokerage2 2
  account 0
  date 1
  description 2
  amount 5
  currency 6
  note_symbol 4
  note_quantity 3
  note "${note_quantity} ${note_symbol}"
  symbol "${note_symbol}" description DRIP
`))
	assert.True(t, s.Scan(), "Failed scanning first line: %s", s.Err())
	line := s.Bytes()
	src := ScanSource(line, s)
	assert.NotNil(t, src)
	assert.Equal(t, src.name, "mybank")
	assert.Equal(t, src.skip, 1)
	assert.Equal(t, len(src.fields), 5)
	get := func(name string, row ...string) string { return src.Value(name, row) }
	assert.Equal(t, get("amount", "AcctID", "12/11", "desc", "50.45", "note"), "50.45")
	assert.Equal(t, get("amount", "AcctID", "12/11", "desc", "", "note VALUE = 70.777"), "-70.777")
	assert.Equal(t, get("amount", "AcctID", "12/11", "desc", "", "note"), "")
	assert.Equal(t, get("date", "AcctID", "12/11", "desc", "50.45", "note"), "12/11")
	assert.Equal(t, get("account", "AcctID", "12/11", "desc", "50.45", "note"), "XXX")

	src = ScanSource(s.Bytes(), s)
	assert.NotNil(t, src)
	assert.Equal(t, src.name, "mybrokerage2")
	assert.Equal(t, src.skip, 2)
	assert.Equal(t, len(src.fields), 9)
	assert.Equal(t, get("note", "AcctID", "12/11", "desc", "50.45", "VBAL", "100.00", "CAD"), "50.45 VBAL")
	assert.Equal(t, get("symbol", "AcctID", "12/11", "desc", "50.45", "VBAL", "100.00", "CAD"), "")
	assert.Equal(t, get("symbol", "AcctID", "12/11", "DRIP", "50.45", "VBAL", "100.00", "CAD"), "VBAL")
}

func Test_RulesWriteRoundTripAndEdgeCases(t *testing.T) {
	// Write rules with standard-label source + conditional derived field and verify round-trip
	in := `src 1
  account 0
  description 4
  date 1
  amount 7
  amount 3 "-$1" VALUE = \s+([\d\.\-]+)
  symbol "VXF" description DRIP
  quantity 5
  note "fixed"
---
XXX Assets:Investments:XXX
  Expenses:Fees Fee|HST
`
	r1 := ReadRules(strings.NewReader(in))
	var buf bytes.Buffer
	r1.Write(&buf)
	written := buf.String()
	assert.True(t, strings.Contains(written, "src 1\n"), "got:\n%s", written)
	assert.True(t, strings.Contains(written, "  account 0\n"), "got:\n%s", written)
	assert.True(t, strings.Contains(written, "  note \"fixed\"\n"), "got:\n%s", written)
	assert.True(t, strings.Contains(written, "  symbol \"VXF\" description DRIP\n"), "got:\n%s", written)

	// Re-parse written rules
	r2 := ReadRules(strings.NewReader(written))
	assert.NotNil(t, r2.sources["src"])
	assert.Equal(t, r2.sources["src"].skip, 1)
	assert.NotNil(t, r2.Accounts["XXX"])

	// ReadRules with nothing after --- returns sources without RuleIndex
	onlySrc := ReadRules(strings.NewReader("only 0\n  account 0\n---\n"))
	assert.NotNil(t, onlySrc.sources["only"])
	assert.True(t, onlySrc.RuleIndex == nil)

	// ScanSource returns nil for invalid header
	s := bufio.NewScanner(strings.NewReader("  indented\n"))
	assert.True(t, s.Scan())
	assert.True(t, ScanSource(s.Bytes(), s) == nil)

	// Direct field with constant output (no $1) and non-digit $ literal; derived field with non-{ $ literal
	s2 := bufio.NewScanner(strings.NewReader("misc 0\n  description 0 \"CONST\" foo\n  note 0 \"$x\" bar\n  currency \"$CAD\"\n"))
	assert.True(t, s2.Scan())
	misc := ScanSource(s2.Bytes(), s2)
	assert.Equal(t, misc.Value("description", []string{"foo"}), "CONST")
	assert.Equal(t, misc.Value("note", []string{"bar"}), "x")
	assert.Equal(t, misc.Value("currency", []string{""}), "CAD")
}
