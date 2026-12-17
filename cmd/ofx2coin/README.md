Converts OFX/QFX files into coin transactions.

* loads the `$COINDB` journal (commodities, prices, accounts, and existing transactions)
* loads classification rules from `$COINDB/ofx.rules`
* loads OFX/QFX files specified as command-line arguments
* converts OFX bank/credit card transactions to coin transactions
  using the provided rules to match transaction descriptions/payees to target accounts
* if a match is not found, the target account is set to `Unbalanced` and needs to be corrected manually
* attaches the statement balance to the last imported bank transaction
* performs basic duplicate detection (against existing journal transactions and within the import) and removes duplicates unless `-keep-dupes` is specified (removals are reported to stderr)
* outputs all transactions sorted by date

Other flags: `-rules` dumps/formats the loaded rules, `-ids` lists accounts with legacy `ofx_acctid` directives, and `-bmo` enables a workaround for Bank of Montreal QFX files (see Notes below).

## ofx.rules

The file contains groups of rules, one rule per line. The groups are associated either with a specific account or with a label that can be used to include that group in other groups to allow sharing of rules between accounts.

When importing transactions for a given account the tool will apply the rule group associated with that account, matched via the account ID from the OFX/QFX file. (If an account ID has no entry in `ofx.rules`, `ofx2coin` falls back to matching the legacy `ofx_acctid` directive in `accounts.coin`.)

Each rule group starts with a line containing either a label, or an account ID and account name (full or shortened expression). This is followed by lines starting with whitespace containing either a group reference or a rule.

A group reference is simply a group name prefixed with `@`. Referencing a group includes all the rules of the referenced group in the referencing group.

A rule is an account name (or `--` to drop matching transactions from the import) followed by a regular expression (e.g. patterns separated with `|`). The rules are matched against transaction descriptions in the order in which they are listed. The search stops on the first match and the corresponding account is used as the transaction counterpart of the imported account.

A rule can also be followed by one or more note lines (indented and prefixed with `; `), which will be automatically applied to all matching transactions. This can be used for tagging.

```
common
  Expenses:Groceries       FRESHCO|COSTCO WHOLESALE|FARM BOY|LOBLAWS
  Expenses:Auto:Gas        COSTCO GAS|PETROCAN|SHELL
389249328477983 Assets:Bank:Savings
  @common
  Income:Interest     Interest
392843029797099 Assets:Bank:Checking
  @common
  Income:Salary       ACME PAY 
```

## Suggested Import Procedure

* assuming we're working in the directory where the coin files are located
    `cd $COINDB`
* create a coin file from the ofx files
    `ofx2coin *.qfx >new.coin`
* clean up `new.coin`
    * delete duplicate transactions
        `coin stats -d`
    * use `coin stats` to verify final balances and fix what's wrong
    * replace all `Unbalanced` references with existing accounts
        `coin stats -u`
    * fix classification errors (update `$COINDB/ofx.rules` as necessary)
    * add transaction comments (e.g. what was bought for larger items)
* append `new.coin` to the target file and remove `new.coin`
    `cat new.coin >>2019.coin && rm new.coin`
* format and re-sort the combined file in place with `coin fmt`
    `coin fmt -i 2019.coin`
* check the diffs in the target file, e.g.
    `git diff 2019.coin`
* check stats again (`coin stats`) and commit the changes


## Notes

If you get the error `Invalid message set: BANKMSGSETV1` (observed with QFX files from Bank of Montreal) try the `-bmo` flag.
(See [bmo.go](bmo.go) for more details.)
