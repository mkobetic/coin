package main

import (
	"bufio"
	"sort"
	"strings"

	"github.com/mkobetic/coin/internal/coin"
)

func trim(ps []*coin.Posting, begin, end coin.Date) []*coin.Posting {
	if !begin.IsZero() {
		from := sort.Search(len(ps), func(i int) bool {
			return !ps[i].Transaction.Posted.Before(begin.Time)
		})
		if from == len(ps) {
			return nil
		}
		ps = ps[from:]
	}
	if !end.IsZero() {
		to := sort.Search(len(ps), func(i int) bool {
			return !ps[i].Transaction.Posted.Before(end.Time)
		})
		if to == len(ps) {
			return ps
		}
		ps = ps[:to]
	}
	return ps
}

func trimWS(in ...string) (out []string) {
	for _, line := range in {
		var w strings.Builder
		words := bufio.NewScanner(strings.NewReader(line))
		words.Split(bufio.ScanWords)
		wIsFirst := true
		for words.Scan() {
			if !wIsFirst {
				w.WriteByte(' ')
			}
			w.Write(words.Bytes())
			wIsFirst = false
		}
		out = append(out, w.String())
	}
	return out
}
