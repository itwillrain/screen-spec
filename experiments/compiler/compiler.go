package main

import (
 "errors"
 "fmt"
 "strconv"
 "strings"
)

type statement struct {
 line int
 words []string
}

func ident(s string) bool {
 if s == "" { return false }
 for i,c := range s {
  if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || i > 0 && c >= '0' && c <= '9') { return false }
 }
 return true
}

func parse(source string) ([]statement,error) {
 var ast []statement
 for i,line := range strings.Split(source,"\n") {
  w := strings.Fields(line)
  if len(w)==0 { continue }
  ok := false
  if len(ast)==0 {
   ok = w[0]=="screen" && len(w)>=3
   for _,word := range w[1:] { ok = ok && ident(word) }
  } else if w[0]=="field" {
   ok = len(w)==3 && ident(w[1]) && (w[2]=="number" || w[2]=="boolean")
  } else if w[0]=="input" {
   ok = len(w)==9 && ident(w[1]) && ident(w[2]) && w[3]=="->" && ident(w[4]) && w[5]=="when" && ident(w[6]) && (w[7]=="==" || w[7]=="!=")
  }
  if !ok {return nil,fmt.Errorf("E_PARSE:%d",i+1)}
  ast=append(ast,statement{i+1,w})
 }
 if len(ast)==0 {return nil,errors.New("E_PARSE:1")}
 return ast,nil
}

type field struct { index int; kind string }

func compile(source string) string {
 ast,err:=parse(source)
 if err!=nil {return err.Error()}
 states:=map[string]int{}
 fields:=map[string]field{}
 seen:=map[string]bool{}
 var ir strings.Builder
 for _,node:=range ast{
  w:=node.words
  fail:=func(code string)string{return code+":"+strconv.Itoa(node.line)}
  switch w[0] {
  case "screen":
   for i,s:=range w[2:]{
    if _,ok:=states[s];ok{return fail("E_DUPLICATE")}
    states[s]=i
   }
  case "field":
   if _,ok:=fields[w[1]];ok{return fail("E_DUPLICATE")}
   fields[w[1]]=field{len(fields),w[2]}
  case "input":
   if seen[w[1]]{return fail("E_DUPLICATE")}
   seen[w[1]]=true
   from,ok:=states[w[2]]
   to,ok2:=states[w[4]]
   if !ok || !ok2{return fail("E_STATE")}
   f,ok:=fields[w[6]]
   if !ok{return fail("E_FIELD")}
   literal:=w[8]
   tag:="b:"
   if f.kind=="number"{
    n,e:=strconv.ParseInt(literal,10,32)
    if e!=nil || strconv.FormatInt(n,10)!=literal{return fail("E_TYPE")}
    tag="n:"
   } else if literal!="true" && literal!="false" {return fail("E_TYPE")}
   fmt.Fprintf(&ir,"%s %d %d %d %s %s%s\n",w[1],from,to,f.index,w[7],tag,literal)
  }
 }
 return ir.String()
}
