package main

import (
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

var CAD = &coin.Commodity{Id: "CAD", Decimals: 2}

func makeTimeTotals(by *timeReducer, totals ...string) *timeTotals {
	var all []*timeTotal
	var current *timeTotal
	for _, in := range totals {
		parts := strings.Split(in, ":")
		t := coin.MustParseDate(parts[0])
		var amt *coin.Amount
		if len(parts) > 1 {
			amt = coin.MustParseAmount(parts[1], CAD)
		} else {
			amt = coin.NewZeroAmount(CAD)
		}
		current = &timeTotal{
			Time:  t,
			total: amt,
		}
		all = append(all, current)
	}
	return &timeTotals{
		timeReducer: by,
		all:         all,
		current:     current,
	}
}

func Test_MergeTotals(t *testing.T) {
	coin.WithDate("2025/3/3", func() {
		t1 := makeTimeTotals(&month, "1/1:1", "2/2:2", "4/4:4")
		t2 := makeTimeTotals(&month, "2/2:10", "3/3:30", "5/5:50")
		assert.Equal(t, t1.String(), "3(2025/01/01-2025/04/04)")
		assert.Equal(t, t2.String(), "3(2025/02/02-2025/05/05)")
		t1.mergeTotals(t2, false)
		assert.EqualStrings(t,
			tsToStrings(t1.all...),
			"2025/01/01: 1.00",
			"2025/02/02: 12.00",
			"2025/03/03: 30.00",
			"2025/04/04: 4.00",
			"2025/05/05: 50.00",
		)
	})
}

func Test_MergeTotalsTimeOnly(t *testing.T) {
	coin.WithDate("2025/3/3", func() {
		t1 := makeTimeTotals(&month, "1/1:1", "2/2:2", "4/4:4")
		t2 := makeTimeTotals(&month, "2/2:10", "3/3:30", "5/5:50")
		assert.Equal(t, t1.String(), "3(2025/01/01-2025/04/04)")
		assert.Equal(t, t2.String(), "3(2025/02/02-2025/05/05)")
		t1.mergeTotals(t2, true)
		assert.EqualStrings(t,
			tsToStrings(t1.all...),
			"2025/01/01: 1.00",
			"2025/02/02: 2.00",
			"2025/03/03: 0.00",
			"2025/04/04: 4.00",
			"2025/05/05: 0.00",
		)
	})
}

func Test_TimeTotalAndAccountTotalsHelpers(t *testing.T) {
	day := coin.MustParseDate("2025/01/15")

	// Empty timeTotal
	empty := &timeTotal{Time: day}
	assert.True(t, empty.Commodity() == nil)

	// Category-map timeTotal: Copy(false), Copy(true), Commodity(), String()
	cat := &timeTotal{
		Time: day,
		totals: map[string]*coin.Amount{
			"food": coin.MustParseAmount("25.00", CAD),
		},
	}
	assert.Equal(t, cat.Commodity(), CAD)
	assert.Equal(t, cat.String(), "2025/01/15: { food: 25.00 }")

	cpFull := cat.Copy(false)
	assert.Equal(t, cpFull.totals["food"].String(), "25.00")
	cpKeys := cat.Copy(true)
	assert.Equal(t, cpKeys.totals["food"].String(), "0.00")

	// timeTotals.String edge cases: nil, 0-all category map, 1 element
	var nilTS *timeTotals
	assert.Equal(t, nilTS.String(), "nil()")
	catTS := &timeTotals{current: cat}
	assert.Equal(t, catTS.String(), "1(food ...)")
	singleTS := makeTimeTotals(&month, "2025/01/01:10")
	assert.Equal(t, singleTS.String(), "1(2025/01/01)")

	// accountTotals.String & validate
	acc := &coin.Account{Name: "Food", FullName: "Expenses:Food", Commodity: CAD}
	ats := accountTotals{
		acc: singleTS,
		nil: makeTimeTotals(&month, "2025/01/01:5"),
	}
	s := ats.String()
	assert.True(t, strings.Contains(s, "Food:1(2025/01/01)"))
	assert.True(t, strings.Contains(s, "nil:1(2025/01/01)"))
	ats.validate()
}

func Test_AccountTotalsTopDeterministicTieBreak(t *testing.T) {
	parent := &coin.Account{Name: "Expenses", FullName: "Expenses", Commodity: CAD}
	food := &coin.Account{Name: "Food", FullName: "Expenses:Food", Commodity: CAD}
	auto := &coin.Account{Name: "Auto", FullName: "Expenses:Auto", Commodity: CAD}
	big := &coin.Account{Name: "Rent", FullName: "Expenses:Rent", Commodity: CAD}

	for range 50 {
		ats := accountTotals{
			food:   makeTimeTotals(&month, "2025/01/01:100"),
			parent: makeTimeTotals(&month, "2025/01/01:100"),
			auto:   makeTimeTotals(&month, "2025/01/01:100"),
			big:    makeTimeTotals(&month, "2025/01/01:500"),
		}
		_, order := ats.top(5)
		assert.Equal(t, len(order), 4)
		assert.Equal(t, order[0], big)
		assert.Equal(t, order[1], parent)
		assert.Equal(t, order[2], auto)
		assert.Equal(t, order[3], food)
	}
}
