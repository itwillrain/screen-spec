package main

import (
 "fmt"
 "io"
 "os"
)

func main(){
 b,err:=io.ReadAll(os.Stdin)
 if err!=nil {panic(err)}
 fmt.Print(compile(string(b)))
}
