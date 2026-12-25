package main

import "syscall/js"

func main() {
 js.Global().Set("compileScreen",js.FuncOf(func(_ js.Value, args []js.Value) any {
  return compile(args[0].String())
 }))
 select {}
}
