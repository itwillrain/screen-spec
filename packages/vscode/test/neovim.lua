-- Run from the repository root after pnpm build:vscode.
local function smoke()
  vim.cmd.edit("examples/yabane/screens/weekly.screen")
  local root = vim.fn.getcwd()
  local id = assert(vim.lsp.start({
    name = "screen_spec",
    cmd = { "node", root .. "/packages/vscode/dist/screen-spec-lsp.cjs", "--stdio" },
    root_dir = root,
  }))
  local client = assert(vim.lsp.get_client_by_id(id))
  assert(vim.wait(5000, function() return client.initialized end), "initialize")
  local function request(method, pattern)
    assert(vim.fn.search(pattern, "w") > 0)
    local params = vim.lsp.util.make_position_params(0, client.offset_encoding)
    return assert(vim.lsp.buf_request_sync(0,"textDocument/" .. method, params, 3000)[id].result)
  end
  local items = request("completion", [[bind cell\.\zsoverride]])
  assert(items[1].label == "override")
  local field = request("definition", [[bind cell\.\zsoverride]])
  assert(field.uri == vim.uri_from_bufnr(0))
  assert(vim.fn.getline(field.range.start.line + 1):find("draft override", 1, true))
  local function typo()
    for _, d in ipairs(vim.diagnostic.get(0)) do
      if d.code == "not-draft" then
        return vim.fn.getline(d.lnum + 1):sub(d.col + 1, d.end_col) == "wrong"
      end
    end
    return false
  end
  vim.cmd([[%s/bind cell\.override/bind cell.wrong/]])
  assert(vim.wait(4000, typo), "diagnostic")
  vim.cmd.undo()
  assert(vim.wait(4000, function() return not typo() end), "clear diagnostic")
  vim.cmd.edit("examples/yabane/screens/exchange.screen")
  assert(vim.lsp.buf_attach_client(0,id))
  local dest=request("definition",[[importCsv\.received\.\zscount]])
  assert(dest.uri==vim.uri_from_bufnr(0))
  assert(vim.fn.getline(dest.range.start.line+1):find("count = 0",1,true))
  vim.lsp.stop_client(id)
  print("Screen Spec LSP OK")
end
local ok, err = pcall(smoke)
if not ok then print(err) vim.cmd("cquit") end
vim.cmd("qa!")
