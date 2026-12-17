Generates a journal sample based on a specified time range and a set of internal rules (see [`rules_personal.go`](rules_personal.go)).

```
% gen2coin -h
Usage: gen2coin [flags] [directory path]

Generates a journal sample based on internally defined rules.
If directory path is absent, output transactions to stdout.
Otherwise generates accounts, commodities and transactions files as directed.

Flags:
  -b value
        begin journal on or after this date (default: -3 months)
  -e value
        end journal on or before this date (default: today)
  -j    dump transactions only as JSON to Stdout
  -m    split journal into multiple files by month
  -wb   include balances on postings
  -y    split journal into multiple files by year
```

When a directory path is provided, it must already exist; `-j` only applies when outputting to stdout.

