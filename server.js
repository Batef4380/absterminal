import express from 'express'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { isAddress, getAddress } from 'viem'
import {
  getWalletOverview,
  getTokenBalances,
  getRecentTransactions,
  getInteractedContracts,
  getTokenApprovals,
  getSessionKeys
} from './src/queries.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const app = express()

app.use(express.static(join(__dirname, 'public')))

// Serialize BigInt and Date safely
function safe(obj) {
  return JSON.stringify(obj, (_, v) => {
    if (typeof v === 'bigint') return v.toString()
    return v
  })
}

app.get('/api/scan/:address', async (req, res) => {
  const raw = req.params.address?.trim()

  if (!isAddress(raw)) {
    return res.status(400).json({ error: 'Invalid Ethereum address' })
  }

  const address = getAddress(raw)

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  // Keep-alive ping every 20s
  const ping = setInterval(() => res.write(': ping\n\n'), 20_000)

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${safe(data)}\n\n`)
  }

  try {
    // 1. Overview
    send('status', { step: 1, msg: 'Fetching wallet overview…' })
    const overview = await getWalletOverview(address)
    send('overview', overview)

    // 2. Token balances
    send('status', { step: 2, msg: 'Fetching token balances…' })
    const tokens = await getTokenBalances(address).catch(() => [])
    send('tokens', tokens)

    // 3. Transactions + connected apps (parallel)
    send('status', { step: 3, msg: 'Loading transaction history…' })
    const [transactions, contracts] = await Promise.all([
      getRecentTransactions(address).catch(() => []),
      getInteractedContracts(address).catch(() => [])
    ])
    send('contracts', contracts)
    send('transactions', transactions)

    // 4. Token approvals (ERC20)
    send('status', { step: 4, msg: 'Scanning ERC20 token approvals…' })
    const approvals = await getTokenApprovals(address).catch(() => [])
    send('approvals', approvals)

    // 5. AGW session keys (only for smart contract wallets)
    send('status', { step: 5, msg: 'Fetching AGW session keys…' })
    const sessionKeys = overview.isContract
      ? await getSessionKeys(address).catch(() => [])
      : []
    send('sessionKeys', sessionKeys)

    send('done', { ok: true })
  } catch (err) {
    send('error', { msg: err.message })
  } finally {
    clearInterval(ping)
    res.end()
  }
})

const PORT = process.env.PORT || 4242
app.listen(PORT, () => {
  console.log(`\n  ┌────────────────────────────────────────┐`)
  console.log(`  │  ABSTERMINAL  →  http://localhost:${PORT}  │`)
  console.log(`  └────────────────────────────────────────┘\n`)
})
