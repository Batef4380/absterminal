#!/usr/bin/env node

import { createInterface } from 'readline'
import { isAddress, getAddress } from 'viem'
import chalk from 'chalk'
import ora from 'ora'
import {
  getWalletOverview,
  getTokenApprovals,
  getRecentTransactions,
  getTokenBalances,
  getInteractedContracts
} from './src/queries.js'
import { renderAll } from './src/display.js'

const ORANGE = '#FF6B35'
const DIM    = '#666666'

function banner() {
  console.log()
  console.log(chalk.hex(ORANGE).bold('  ┌─────────────────────────────────────────────────────┐'))
  console.log(
    chalk.hex(ORANGE).bold('  │') +
    '  ' +
    chalk.bold.white('ABSTERMINAL') +
    chalk.hex(DIM)('  ·  Abstract Network Wallet Explorer  ') +
    chalk.hex(ORANGE).bold('│')
  )
  console.log(chalk.hex(ORANGE).bold('  └─────────────────────────────────────────────────────┘'))
  console.log()
}

function prompt(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close()
      resolve(answer)
    })
  })
}

async function main() {
  banner()

  let address = process.argv[2]?.trim()

  if (!address) {
    address = (await prompt(chalk.cyan('  Enter wallet address: '))).trim()
    console.log()
  }

  if (!isAddress(address)) {
    console.error(chalk.red('  ✗  Invalid address. Please provide a valid 0x… Ethereum address.\n'))
    process.exit(1)
  }

  address = getAddress(address) // checksum

  console.log(`  ${chalk.hex(DIM)('Network')}  Abstract Mainnet ${chalk.hex(DIM)('(Chain ID 2741)')}`)
  console.log(`  ${chalk.hex(DIM)('Wallet')}   ${chalk.hex(ORANGE)(address)}`)
  console.log()

  const spinner = ora({
    prefixText: '  ',
    color: 'yellow',
    spinner: 'dots'
  }).start('Fetching wallet overview…')

  let overview, tokens, approvals, transactions, contracts

  try {
    spinner.text = 'Fetching wallet overview…'
    overview = await getWalletOverview(address)

    spinner.text = 'Fetching token balances…'
    tokens = await getTokenBalances(address)

    spinner.text = 'Fetching recent transactions…'
    ;[transactions, contracts] = await Promise.all([
      getRecentTransactions(address),
      getInteractedContracts(address)
    ])

    spinner.text = 'Scanning token approvals (querying on-chain logs)…'
    approvals = await getTokenApprovals(address)

    spinner.succeed(chalk.green('Done'))
  } catch (err) {
    spinner.fail(chalk.red('Error: ' + err.message))
    process.exit(1)
  }

  console.log()
  renderAll({ overview, tokens, approvals, transactions, contracts })
}

main().catch(err => {
  console.error(chalk.red('\n  Fatal: ' + err.message))
  process.exit(1)
})
