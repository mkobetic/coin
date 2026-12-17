package coin

import (
	"bytes"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/check"
)

func init() {
	r := strings.NewReader(`
commodity CAD
  format 1.00 CAD

commodity USD
  format 1.00 USD

account Assets:Bank:Checking
account Assets:Bank:Savings
account Expenses:Groceries
account Expenses:Auto
account Expenses:Auto:Gas
account Expenses:Miscellaneous
account Income:Salary
account Income:Interest
account Liabilities:Credit:MC
`)
	Load(r, "")
	ResolveAccounts()
}

var sample = `
common
  Expenses:Groceries       FRESHCO|COSTCO WHOLESALE|FARM BOY|LOBLAWS
  Expenses:Auto:Gas        COSTCO GAS|PETROCAN|SHELL
389249328477983 Assets:Bank:Savings
  Income:Interest     Interest
392843029797099 Assets:Bank:Checking
    @common
	Income:Salary       ACME PAY 
479347938749398 Liabilities:Credit:MC
  Expenses:Auto            HUYNDAI|TOYOTA
  ; service/maintenance
  @common
  Expenses:Miscellaneous   
`

func Test_ReadRules(t *testing.T) {
	r := strings.NewReader(sample)
	rules, err := ReadRules(r)
	assert.NoError(t, err)
	assert.Equal(t, len(rules.Accounts), 3)
	mc := rules.Accounts["479347938749398"]
	assert.NotNil(t, mc)
	assert.Equal(t, len(mc.Rules), 3)
	r1, ok := mc.Rules[0].(*Rule)
	assert.True(t, ok)
	assert.Equal(t, len(r1.Notes), 1)
	assert.Equal(t, r1.Notes[0], "service/maintenance")
}

func Test_Classification(t *testing.T) {
	r := strings.NewReader(sample)
	rules, err := ReadRules(r)
	assert.NoError(t, err)
	for _, fix := range []struct {
		from  string
		payee string
		to    string
	}{
		{"479347938749398", "[TR] COSTCO WHOLESALE #9239", "Expenses:Groceries"},
		{"479347938749398", "JOE'S DINER", "Expenses:Miscellaneous"},
	} {
		rule := rules.AccountRulesFor(fix.from).RuleFor(fix.payee)
		assert.NotNil(t, rule)
		account := rule.Account
		if account.FullName != fix.to {
			t.Errorf("mismatched\nexp: %s\ngot: %s\n", fix.to, account.FullName)
		}
	}
}

func Test_RulesWriteRoundTrip(t *testing.T) {
	rules, err := ReadRules(strings.NewReader(sample))
	assert.NoError(t, err)

	var buf bytes.Buffer
	assert.NoError(t, rules.Write(&buf))

	reparsed, err := ReadRules(&buf)
	assert.NoError(t, err)
	assert.Equal(t, len(reparsed.Sets), len(rules.Sets))
	assert.Equal(t, len(reparsed.Accounts), len(rules.Accounts))

	// Matching behavior preserved after round-trip
	rule := reparsed.AccountRulesFor("479347938749398").RuleFor("FARM BOY")
	assert.NotNil(t, rule)
	assert.Equal(t, rule.Account.FullName, "Expenses:Groceries")

	// No match returns nil
	assert.True(t, reparsed.AccountRulesFor("389249328477983").RuleFor("NO MATCH") == nil)
}

func Test_RulesEdgeCases(t *testing.T) {
	// Empty reader returns nil, nil
	ri, err := ReadRules(strings.NewReader(""))
	assert.NoError(t, err)
	assert.True(t, ri == nil)

	// Drop rule (--) produces nil Account
	ri, err = ReadRules(strings.NewReader("389249328477983 Assets:Bank:Savings\n  -- IGNORE ME\n"))
	assert.NoError(t, err)
	rule := ri.AccountRulesFor("389249328477983").RuleFor("IGNORE ME")
	assert.NotNil(t, rule)
	assert.True(t, rule.Account == nil)

	// AccountRulesFor fallback to FindAccountOfxId
	withCleanJournal(t)
	Load(strings.NewReader(`
commodity CAD
  format 1.00 CAD
account Assets:Bank:Checking
  ofx_acctid 999888777
`), "accounts.coin")
	ResolveAccounts()
	emptyIdx := &RuleIndex{Accounts: map[string]*AccountRules{}}
	ar := emptyIdx.AccountRulesFor("999888777")
	assert.NotNil(t, ar)
	assert.Equal(t, ar.Account.FullName, "Assets:Bank:Checking")

	// Unknown OFX account triggers check.If exit
	exited := false
	origOut, origExit := check.Output, check.Exit
	var errBuf bytes.Buffer
	check.Output = &errBuf
	check.Exit = func(int) { exited = true; panic("exit") }
	t.Cleanup(func() { check.Output, check.Exit = origOut, origExit })
	func() {
		defer func() { _ = recover() }()
		emptyIdx.AccountRulesFor("unknown-acct")
	}()
	assert.True(t, exited)

	// Invalid ruleset reference panics
	func() {
		defer func() {
			if r := recover(); r == nil {
				t.Errorf("expected panic for invalid ruleset ref")
			}
		}()
		_, _ = ReadRules(strings.NewReader("12345 Assets:Bank:Checking\n  @missing\n"))
	}()
}
