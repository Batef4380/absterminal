import chalk from 'chalk'
import Table from 'cli-table3'

const ORANGE = '#FF6B35'
const DIM    = '#666666'
const W      = 58

function short(addr) {
  if (!addr) return '???'
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

function section(label) {
  const bar  = chalk.hex(ORANGE)('▌')
  const text = chalk.bold.white(` ${label} `)
  const line = chalk.hex(DIM)('─'.repeat(W - label.length - 3))
  return `\n${bar}${text}${line}`
}

export function renderAll({ overview, tokens, approvals, transactions, contracts }) {

  // ── Overview ────────────────────────────────────────────────────────────────
  console.log(section('WALLET OVERVIEW'))
  console.log()
  console.log(`  ${chalk.hex(DIM)('Address'.padEnd(14))}${chalk.hex(ORANGE).bold(overview.address)}`)
  console.log(`  ${chalk.hex(DIM)('Type'.padEnd(14))}${overview.isContract ? chalk.cyan(overview.walletType) : chalk.white(overview.walletType)}`)
  console.log(`  ${chalk.hex(DIM)('ETH Balance'.padEnd(14))}${chalk.white(overview.ethBalance)} ${chalk.hex(DIM)('ETH')}`)
  console.log(`  ${chalk.hex(DIM)('Transactions'.padEnd(14))}${chalk.white(overview.txCount.toLocaleString())}`)

  if (overview.isContract) {
    console.log()
    console.log(`  ${chalk.cyan('●')} ${chalk.cyan('Abstract Global Wallet (AGW) detected — smart contract account')}`)
  }

  // ── Token balances ───────────────────────────────────────────────────────────
  console.log(section('TOKEN BALANCES'))
  console.log()

  if (tokens.length === 0) {
    console.log(`  ${chalk.hex(DIM)('No token balances found')}`)
  } else {
    const table = new Table({
      head: [
        chalk.hex(ORANGE)('Token'),
        chalk.hex(ORANGE)('Symbol'),
        chalk.hex(ORANGE)('Balance')
      ],
      style: { head: [], border: ['gray'] },
      colWidths: [22, 10, 18]
    })
    for (const t of tokens) {
      table.push([
        chalk.white(t.name.length > 20 ? t.name.slice(0, 19) + '…' : t.name),
        chalk.cyan(t.symbol),
        chalk.white(t.balance)
      ])
    }
    console.log(table.toString())
  }

  // ── Token approvals ──────────────────────────────────────────────────────────
  console.log(section('TOKEN APPROVALS'))
  console.log()

  if (approvals.length === 0) {
    console.log(`  ${chalk.green('✓')}  ${chalk.green('No active token approvals found')}`)
  } else {
    if (approvals.some(a => a.isUnlimited)) {
      console.log(`  ${chalk.yellow('⚠')}  ${chalk.yellow('Unlimited approvals detected — revoke unused ones to reduce risk')}`)
      console.log()
    }

    const table = new Table({
      head: [
        chalk.hex(ORANGE)('Token'),
        chalk.hex(ORANGE)('Spender'),
        chalk.hex(ORANGE)('Allowance'),
        chalk.hex(ORANGE)('Block #')
      ],
      style: { head: [], border: ['gray'] },
      colWidths: [10, 18, 15, 12]
    })

    for (const a of approvals) {
      const allowStr = a.isUnlimited
        ? chalk.red.bold('Unlimited')
        : chalk.yellow(a.allowanceFormatted + ' ' + a.tokenSymbol)

      table.push([
        chalk.white(a.tokenSymbol.slice(0, 8)),
        chalk.hex(DIM)(short(a.spender)),
        allowStr,
        chalk.hex(DIM)(a.blockNumber?.toString() ?? '?')
      ])
    }

    console.log(table.toString())
    console.log()
    console.log(`  ${chalk.hex(DIM)('Revoke at →')} ${chalk.underline.cyan('https://abscan.org/tokenapprovalchecker')}`)
  }

  // ── Connected apps ───────────────────────────────────────────────────────────
  console.log(section('CONNECTED APPS'))
  console.log()

  if (contracts.length === 0) {
    console.log(`  ${chalk.hex(DIM)('No contract interactions found')}`)
  } else {
    const table = new Table({
      head: [
        chalk.hex(ORANGE)('Contract'),
        chalk.hex(ORANGE)('Calls'),
        chalk.hex(ORANGE)('Last Seen')
      ],
      style: { head: [], border: ['gray'] },
      colWidths: [20, 8, 16]
    })

    for (const c of contracts) {
      table.push([
        chalk.white(short(c.address)),
        chalk.cyan(String(c.txCount)),
        chalk.hex(DIM)(c.lastSeen.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))
      ])
    }

    console.log(table.toString())
  }

  // ── Recent transactions ───────────────────────────────────────────────────────
  console.log(section('RECENT TRANSACTIONS'))
  console.log()

  if (transactions.length === 0) {
    console.log(`  ${chalk.hex(DIM)('No transactions found')}`)
  } else {
    const table = new Table({
      head: [
        chalk.hex(ORANGE)('Hash'),
        chalk.hex(ORANGE)('Type'),
        chalk.hex(ORANGE)('Value'),
        chalk.hex(ORANGE)('Date')
      ],
      style: { head: [], border: ['gray'] },
      colWidths: [14, 14, 16, 14]
    })

    for (const tx of transactions) {
      const type = tx.isError
        ? chalk.red('✗ Failed')
        : tx.isContractCall
        ? (tx.isOutgoing ? chalk.yellow('→ Call') : chalk.cyan('← Call'))
        : tx.isOutgoing
        ? chalk.yellow('→ Send')
        : chalk.green('← Receive')

      const val = parseFloat(tx.value) > 0
        ? chalk.white(parseFloat(tx.value).toFixed(5) + ' ETH')
        : chalk.hex(DIM)('—')

      table.push([
        chalk.hex(DIM)(short(tx.hash)),
        type,
        val,
        chalk.hex(DIM)(tx.timestamp.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))
      ])
    }

    console.log(table.toString())
    console.log()
    console.log(`  ${chalk.hex(DIM)('Full history →')} ${chalk.underline.cyan(`https://abscan.org/address/${overview.address}`)}`)
  }

  // ── Footer ───────────────────────────────────────────────────────────────────
  console.log()
  console.log(`  ${chalk.hex(DIM)('─'.repeat(W))}`)
  console.log(`  ${chalk.hex(DIM)('Abstract Mainnet (Chain ID 2741)  ·  Abscan API  ·  viem')}`)
  console.log()
}
