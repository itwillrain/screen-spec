" vim -Nu NONE -i NONE -n -es -S packages/vscode/test/weekly.vim
" Test Vim's own buffer coordinates and job channel, without a plugin install.
set encoding=utf-8
function! s:send(method, params, ...) abort
  let msg = {'jsonrpc': '2.0', 'method': a:method, 'params': a:params}
  if a:0
    let msg.id = a:1
  endif
  let body = json_encode(msg)
  call ch_sendraw(s:channel, "Content-Length: " . strlen(body) . "\r\n\r\n" . body)
endfunction

let s:pending = ''
function! s:receive() abort
  while 1
    let boundary = stridx(s:pending, "\r\n\r\n")
    if boundary >= 0
      let size = str2nr(matchstr(s:pending, 'Content-Length: \zs\d\+'))
      if strlen(s:pending) >= boundary + 4 + size
        let data = strpart(s:pending, boundary + 4, size)
        let s:pending = strpart(s:pending, boundary + 4 + size)
        return json_decode(data)
      endif
    endif
    let part = ch_readraw(s:channel, {'timeout': 5000})
    if empty(part)
      throw 'LSP timeout'
    endif
    let s:pending .= part
  endwhile
endfunction

try
  edit examples/yabane/screens/weekly.screen
  let s:job = job_start(['node', 'packages/vscode/dist/screen-spec-lsp.cjs', '--stdio'], {'mode':'raw'})
  let s:channel = job_getchannel(s:job)
  call s:send('initialize', {'processId': v:null, 'rootUri': 'file://' . getcwd(), 'clientInfo': {'name': 'vim-lsp'}, 'capabilities': {}}, 1)
  call assert_equal(1, s:receive().result.capabilities.textDocumentSync)
  call s:send('initialized', {})
  let s:doc = {'uri': 'file://' . expand('%:p'), 'version': 1, 'languageId': 'screen-spec'}
  let s:valid = join(getline(1, '$'), "\n")
  call search('bind cell\.\zsoverride')
  let s:pos = {'line': line('.')-1, 'character': charcol('.')-1}
  let s:doc.text = substitute(s:valid, 'bind cell\.override', 'bind cell.wrong', '')
  call s:send('textDocument/didOpen', {'textDocument': s:doc})
  let s:issue = s:receive().params.diagnostics[0]
  call assert_equal('not-draft', s:issue.code)
  call assert_equal(s:pos, s:issue.range.start)
  let s:query = {'textDocument': {'uri': s:doc.uri}, 'position': s:pos}
  call s:send('textDocument/completion', s:query, 2)
  call assert_equal('override', s:receive().result[0].label)
  call s:send('textDocument/didChange', {'textDocument': {'uri': s:doc.uri, 'version': 2}, 'contentChanges': [{'text': s:valid}]})
  call assert_equal([], s:receive().params.diagnostics)
  call s:send('textDocument/definition', s:query, 3)
  let s:target = s:receive().result
  call assert_equal(s:doc.uri, s:target.uri)
  call search('draft \zsoverride', 'b')
  call assert_equal({'line': line('.')-1, 'character': charcol('.')-1}, s:target.range.start)
catch
  call add(v:errors, v:exception . ' ' . v:throwpoint)
finally
  if exists('s:job')
    call job_stop(s:job)
  endif
endtry
if !empty(v:errors)
  call writefile(v:errors, '/dev/stderr')
  cquit
endif
qa!
