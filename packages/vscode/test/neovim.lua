-- Run from the repository root after pnpm build:vscode.
local function smoke()
  vim.cmd.edit("examples/yabane/weekly.screen.yaml")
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
    return assert(client:request_sync("textDocument/" .. method, params, 3000, 0)).result
  end
  local items = request("completion", [[eventId: \zsapplyPlan]])
  assert(items[1].label == "applyPlan")
  local function typo()
    for _, d in ipairs(vim.diagnostic.get(0)) do
      if d.message:find("badEvent") then return true end
    end
    return false
  end
  vim.cmd([[%s/eventId: applyPlan/eventId: badEvent/]])
  assert(vim.wait(4000, typo), "diagnostic")
  vim.cmd.undo()
  assert(vim.wait(4000, function() return not typo() end), "clear diagnostic")
  vim.cmd.edit("examples/pages/users/edit.screen.yaml")
  assert(vim.lsp.buf_attach_client(0, id))
  local dest = request("definition", "EmailField")
  assert(dest.uri == vim.uri_from_fname(root .. "/examples/components/fields.yaml"))
  client:stop()
  print("Screen Spec LSP OK")
end
local ok, err = pcall(smoke)
if not ok then print(err) vim.cmd("cquit") end
vim.cmd("qa!")
