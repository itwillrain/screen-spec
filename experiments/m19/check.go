package main

import (
 "fmt"
 "os"
 "sort"
 "strconv"
 "strings"
 "time"
)

func check(source string) int {
 seen := make(map[string]bool)
 errors := 0
 for _, line := range strings.Split(source, "\n") {
  if line == "" { continue }
  parts := strings.Split(line, " ")
  if parts[0] == "screen" { clear(seen); continue }
  if len(parts) != 9 || parts[0] != "input" || parts[2] != "editing" ||
   parts[3] != "->" || parts[4] != "applied" || parts[5] != "when" ||
   parts[7] != "!=" || parts[8] != "0" { errors++ }
  if seen[parts[1]] { errors++ }
  seen[parts[1]] = true
 }
 return errors
}

func main() {
 raw, err := os.ReadFile(os.Args[1])
 if err != nil { panic(err) }
 source := string(raw)
 want, err := strconv.Atoi(os.Args[2])
 if err != nil { panic(err) }
 var times []float64
 for i := 0; i < 40; i++ {
  start := time.Now()
  errors := check(source)
  ms := float64(time.Since(start).Nanoseconds()) / 1e6
  if errors != want { panic(errors) }
  if i >= 9 { times = append(times, ms) }
 }
 sort.Float64s(times)
 fmt.Println("median_ms", times[15])
}
