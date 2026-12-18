const { AppError } = require('../../utils/errors');
const {
  EDUCATIONAL_MUTUAL_FUNDS,
  SYNTHETIC_MARKET_SCENARIOS
} = require('./skillCatalogDefinitions');

const MANDATORY_FINANCE_DISCLAIMER =
  'Educational simulation only. Returns are strictly hypothetical mathematical illustrations—mutual fund and equity returns are not guaranteed and vary with market conditions. Taxes, expense ratios, and exit loads are excluded unless explicitly stated. SAARTH never processes real-money investments or recommends real securities.';

function roundInr(num) {
  return Math.round(Number(num) || 0);
}

function sipFutureValue(contributionPerPeriod, periods, periodRate) {
  if (periods <= 0) return 0;
  if (Math.abs(periodRate) < 1e-12) {
    return contributionPerPeriod * periods;
  }
  return contributionPerPeriod * (((Math.pow(1 + periodRate, periods) - 1) / periodRate) * (1 + periodRate));
}

/**
 * Deterministic SIP Future Value engine using equivalent monthly rate r = (1 + R_annual)^(1/12) - 1
 * and formula FV = P * [((1 + r)^n - 1) / r] * (1 + r), with explicit zero-return edge handling.
 */
function calculateSipProjection({
  monthlyAmountInr = 2000,
  years = 10,
  annualReturnPct = 11,
  inflationPct = 6,
  frequency = 'monthly'
}) {
  const P = Number(monthlyAmountInr);
  const yrs = Math.round(Number(years));
  const rateAnnual = Number(annualReturnPct);
  const infAnnual = Number(inflationPct);
  const freq = frequency === 'quarterly' ? 'quarterly' : 'monthly';

  if (!Number.isFinite(P) || P < 100 || P > 10000000) {
    throw new AppError('Monthly SIP amount must be between ₹100 and ₹1,00,00,000.', 400, 'INVALID_SIP_AMOUNT');
  }
  if (!Number.isFinite(yrs) || yrs < 1 || yrs > 40) {
    throw new AppError('Investment duration must be between 1 and 40 years.', 400, 'INVALID_SIP_DURATION');
  }
  if (!Number.isFinite(rateAnnual) || rateAnnual < 0 || rateAnnual > 30) {
    throw new AppError('Assumed annual return must be between 0% and 30%.', 400, 'INVALID_SIP_RATE');
  }
  if (!Number.isFinite(infAnnual) || infAnnual < 0 || infAnnual > 20) {
    throw new AppError('Assumed annual inflation must be between 0% and 20%.', 400, 'INVALID_INFLATION_RATE');
  }

  const periodsPerYear = freq === 'quarterly' ? 4 : 12;
  const contrib = freq === 'quarterly' ? P * 3 : P;
  const periodRate = rateAnnual === 0 ? 0 : Math.pow(1 + rateAnnual / 100, 1 / periodsPerYear) - 1;
  const infRate = infAnnual / 100;

  const yearlySchedule = [];
  for (let y = 1; y <= yrs; y++) {
    const n = y * periodsPerYear;
    const invested = contrib * n;
    const fv = sipFutureValue(contrib, n, periodRate);
    const realVal = fv / Math.pow(1 + infRate, y);
    yearlySchedule.push({
      year: y,
      investedInr: roundInr(invested),
      estimatedValueInr: roundInr(fv),
      estimatedGainInr: roundInr(fv - invested),
      realPurchasingPowerInr: roundInr(realVal)
    });
  }

  const finalRow = yearlySchedule[yearlySchedule.length - 1];
  const durationComparisons = [5, 10, 15, 20].map((cmpYears) => {
    const n = cmpYears * periodsPerYear;
    const invested = contrib * n;
    const fv = sipFutureValue(contrib, n, periodRate);
    return {
      years: cmpYears,
      investedInr: roundInr(invested),
      estimatedValueInr: roundInr(fv),
      estimatedGainInr: roundInr(fv - invested)
    };
  });

  return {
    inputs: { monthlyAmountInr: P, years: yrs, annualReturnPct: rateAnnual, inflationPct: infAnnual, frequency: freq },
    formula: 'FV = P × [((1 + r)^n − 1) / r] × (1 + r)  where r = (1 + R_annual)^(1/m) − 1',
    summary: {
      totalInvestedInr: finalRow.investedInr,
      estimatedValueInr: finalRow.estimatedValueInr,
      estimatedGainInr: finalRow.estimatedGainInr,
      realPurchasingPowerInr: finalRow.realPurchasingPowerInr,
      effectiveMonthlyRatePct: Number((periodRate * 100).toFixed(4))
    },
    yearlySchedule,
    durationComparisons,
    assumptions: [
      `Equivalent ${freq} compounding rate derived from ${rateAnnual}% assumed annual effective return.`,
      `Purchasing power discounted at ${infAnnual}% assumed annual inflation.`,
      'Zero taxes, brokerage, and expense ratio adjustments applied in baseline mode.'
    ],
    disclaimer: MANDATORY_FINANCE_DISCLAIMER
  };
}

/**
 * Deterministic Compound vs Simple Interest & Inflation Purchasing Power model.
 */
function calculateInterestAndInflation({
  principalInr = 10000,
  annualRatePct = 8,
  years = 10,
  compoundingPerYear = 1,
  inflationPct = 6
}) {
  const P = Number(principalInr);
  const r = Number(annualRatePct) / 100;
  const t = Math.round(Number(years));
  const k = Math.max(1, Math.min(12, Math.round(Number(compoundingPerYear || 1))));
  const inf = Number(inflationPct) / 100;

  if (!Number.isFinite(P) || P < 100 || P > 100000000) {
    throw new AppError('Principal must be between ₹100 and ₹10,00,00,000.', 400, 'INVALID_PRINCIPAL');
  }
  if (!Number.isFinite(r) || r < 0 || r > 0.35 || !Number.isFinite(t) || t < 1 || t > 40) {
    throw new AppError('Rate (0–35%) or duration (1–40 years) is out of range.', 400, 'INVALID_INTEREST_PARAMS');
  }
  if (!Number.isFinite(inf) || inf < 0 || inf > 0.25) {
    throw new AppError('Inflation must be between 0% and 25%.', 400, 'INVALID_INFLATION_RATE');
  }

  const schedule = [];
  for (let y = 1; y <= t; y++) {
    const simpleVal = P * (1 + r * y);
    const compoundVal = P * Math.pow(1 + r / k, k * y);
    const nominalCash = P;
    const realCashPower = nominalCash / Math.pow(1 + inf, y);
    const realCompoundPower = compoundVal / Math.pow(1 + inf, y);
    schedule.push({
      year: y,
      simpleInterestValueInr: roundInr(simpleVal),
      compoundInterestValueInr: roundInr(compoundVal),
      idleCashNominalInr: roundInr(nominalCash),
      idleCashRealPowerInr: roundInr(realCashPower),
      compoundRealPowerInr: roundInr(realCompoundPower)
    });
  }

  const last = schedule[schedule.length - 1];
  return {
    inputs: { principalInr: P, annualRatePct: Number(annualRatePct), years: t, compoundingPerYear: k, inflationPct: Number(inflationPct) },
    formulas: {
      simpleInterest: 'A_SI = P × (1 + r × t)',
      compoundInterest: 'A_CI = P × (1 + r / k)^(k × t)',
      realValue: 'Real_Power = Nominal / (1 + inflation)^t'
    },
    summary: {
      finalSimpleInr: last.simpleInterestValueInr,
      finalCompoundInr: last.compoundInterestValueInr,
      compoundingAdvantageInr: last.compoundInterestValueInr - last.simpleInterestValueInr,
      idleCashRealPowerInr: last.idleCashRealPowerInr,
      compoundRealPowerInr: last.compoundRealPowerInr
    },
    schedule,
    disclaimer: MANDATORY_FINANCE_DISCLAIMER
  };
}

/**
 * Evaluates student's reasoning comparing fictional educational mutual funds.
 * Deliberately does NOT claim any single fund is the universally "correct investment".
 */
function evaluateMutualFundComparison({
  goalHorizon = 'long_7plus_y',
  riskTolerance = 'moderate',
  exploredFundIds = [],
  rationale = ''
}) {
  const cleanRationale = String(rationale || '').trim();
  if (cleanRationale.length < 15) {
    throw new AppError('Write a brief 1–2 sentence explanation describing which risk and horizon trade-offs matter for your goal.', 400, 'RATIONALE_REQUIRED');
  }

  const selectedFunds = EDUCATIONAL_MUTUAL_FUNDS.filter((f) => exploredFundIds.includes(f.fundId));
  const lowered = cleanRationale.toLowerCase();
  const mentionedConcepts = {
    horizon: /year|horizon|long|short|term|time/.test(lowered),
    risk: /risk|volatil|fluctuat|loss|safe|stable|swing/.test(lowered),
    costOrDiversification: /expense|fee|cost|diversif|index|debt|equity|hybrid/.test(lowered)
  };
  const conceptHits = Object.values(mentionedConcepts).filter(Boolean).length;
  const fundCountBonus = selectedFunds.length >= 2 ? 25 : (selectedFunds.length === 1 ? 15 : 0);
  const scorePct = Math.min(100, 25 + conceptHits * 20 + fundCountBonus);

  let tradeOffSummary = '';
  if (goalHorizon === 'short_1_2y') {
    tradeOffSummary = 'For a short 1–2 year horizon, higher-equity examples carry large downside volatility risk if markets dip right before you need cash; lower-volatility debt examples prioritize liquidity/stability despite lower upside.';
  } else if (goalHorizon === 'medium_3_5y') {
    tradeOffSummary = 'For a 3–5 year horizon, balancing equity growth with debt cushion (hybrid-style mix) aims to reduce sharp swings while outpacing inflation.';
  } else {
    tradeOffSummary = 'Over 7+ years, compounding + lower expense ratios (e.g., index vs higher-fee active examples) meaningfully affect long-term outcomes, while equity still requires tolerating interim drawdowns.';
  }

  return {
    goalHorizon,
    riskTolerance,
    exploredFunds: selectedFunds.map((f) => f.name),
    mentionedConcepts,
    scorePct,
    feedback: `${tradeOffSummary} Notice this exercise evaluates your reasoning about risk, horizon, and expense trade-offs—never one "correct" fund.`,
    disclaimer: MANDATORY_FINANCE_DISCLAIMER
  };
}

/**
 * Simulated ₹1,00,000 Educational Portfolio Allocator + Synthetic Stress Scenario Runner.
 */
function simulatePortfolioAllocation({
  startingCapitalInr = 100000,
  allocation = { equityPct: 35, indexPct: 30, debtPct: 25, cashPct: 10 },
  scenarioId = 'baseline_steady'
}) {
  const cap = Number(startingCapitalInr) || 100000;
  const eq = Number(allocation?.equityPct ?? 0);
  const idx = Number(allocation?.indexPct ?? 0);
  const debt = Number(allocation?.debtPct ?? 0);
  const cash = Number(allocation?.cashPct ?? 0);

  for (const val of [eq, idx, debt, cash]) {
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      throw new AppError('Each asset allocation percentage must be between 0% and 100%.', 400, 'INVALID_ALLOCATION');
    }
  }
  const sum = Math.round((eq + idx + debt + cash) * 100) / 100;
  if (Math.abs(sum - 100) > 0.1) {
    throw new AppError(`Asset percentages must sum to 100% (currently ${sum}%).`, 400, 'ALLOCATION_SUM_NOT_100');
  }

  const scenario = SYNTHETIC_MARKET_SCENARIOS[scenarioId] || SYNTHETIC_MARKET_SCENARIOS.baseline_steady;
  const weights = [
    { key: 'equity', label: 'Active Equity Bucket', pct: eq, ratePct: scenario.impactsPct.equity },
    { key: 'index', label: 'Broad Index Funds', pct: idx, ratePct: scenario.impactsPct.index },
    { key: 'debt', label: 'Debt / Fixed Income', pct: debt, ratePct: scenario.impactsPct.debt },
    { key: 'cash', label: 'Emergency Cash', pct: cash, ratePct: scenario.impactsPct.cash }
  ];

  const breakdown = weights.map((w) => {
    const startAmt = (cap * w.pct) / 100;
    const endAmt = startAmt * (1 + w.ratePct / 100);
    return {
      asset: w.label,
      allocationPct: w.pct,
      startingInr: roundInr(startAmt),
      scenarioReturnPct: w.ratePct,
      endingInr: roundInr(endAmt),
      changeInr: roundInr(endAmt - startAmt)
    };
  });

  const endingTotal = breakdown.reduce((s, b) => s + b.endingInr, 0);
  const netReturnPct = Number((((endingTotal - cap) / cap) * 100).toFixed(2));
  const inflationRate = scenario.inflationRatePct || 6.0;
  const realEndingInr = roundInr(endingTotal / (1 + inflationRate / 100));

  // Concentration metric (Herfindahl index normalized)
  const hhi = (Math.pow(eq / 100, 2) + Math.pow(idx / 100, 2) + Math.pow(debt / 100, 2) + Math.pow(cash / 100, 2));
  const diversificationScore = Math.max(10, Math.min(100, Math.round((1 - hhi) * 133)));
  const concentrationWarning = (eq + idx > 85)
    ? 'High equity concentration: short-term market drops can cause sharp portfolio drawdowns.'
    : (cash > 60 ? 'Over 60% idle cash loses real purchasing power quickly if inflation stays high.' : 'Well-balanced mix across growth and stability buckets.');

  return {
    startingCapitalInr: cap,
    scenario: { id: scenario.id, label: scenario.label, description: scenario.description, inflationAssumedPct: inflationRate },
    breakdown,
    summary: {
      endingValueInr: endingTotal,
      netChangeInr: endingTotal - cap,
      netReturnPct,
      realPurchasingPowerInr: realEndingInr,
      diversificationScore,
      concentrationWarning
    },
    disclaimer: MANDATORY_FINANCE_DISCLAIMER
  };
}

/**
 * Interactive Budgeting, Emergency Shock & Risk-Return Decision Simulator Evaluator.
 */
function evaluateFinancialDecisionGame({ gameType, payload = {} }) {
  if (gameType === 'budget_game') {
    const income = Number(payload.monthlyIncomeInr || 30000);
    const needs = Number(payload.needsInr || 0);
    const wants = Number(payload.wantsInr || 0);
    const savings = Number(payload.savingsInr || 0);
    const emergency = Number(payload.emergencyInr || 0);
    const goals = Number(payload.goalsInr || 0);

    if (!Number.isFinite(income) || income < 1000) {
      throw new AppError('Monthly hypothetical income must be at least ₹1,000.', 400, 'INVALID_INCOME');
    }
    const spent = needs + wants + savings + emergency + goals;
    const unallocated = income - spent;
    const pct = (v) => Number(((v / income) * 100).toFixed(1));

    const messages = [];
    let score = 100;
    if (spent > income) {
      score -= 35;
      messages.push(`Overspent by ₹${roundInr(spent - income)}! Spending beyond income leads to debt stress.`);
    } else if (unallocated > income * 0.15) {
      messages.push(`₹${roundInr(unallocated)} remains unallocated—assign spare rupees purposefully to savings or goals.`);
    }
    if (pct(needs) < 30) {
      score -= 15;
      messages.push(`Needs at ${pct(needs)}% may under-budget essentials (food, rent, utilities, commute).`);
    }
    if (pct(wants) > 40) {
      score -= 20;
      messages.push(`Wants are high (${pct(wants)}%), squeezing long-term savings.`);
    }
    if (emergency <= 0) {
      score -= 20;
      messages.push('₹0 assigned to Emergency Fund leaves you vulnerable to surprise bills.');
    }
    if (savings + emergency + goals >= income * 0.2 && spent <= income) {
      messages.push(`Strong habit! You dedicated ${pct(savings + emergency + goals)}% toward savings, emergencies, and goals.`);
    }

    return {
      gameType: 'budget_game',
      monthlyIncomeInr: roundInr(income),
      totalAllocatedInr: roundInr(spent),
      unallocatedInr: roundInr(unallocated),
      ratiosPct: { needs: pct(needs), wants: pct(wants), savings: pct(savings), emergency: pct(emergency), goals: pct(goals) },
      scorePct: Math.max(0, Math.min(100, score)),
      feedback: messages.join(' ') || 'Balanced monthly allocation across needs, wants, emergency buffer, and future goals!',
      disclaimer: MANDATORY_FINANCE_DISCLAIMER
    };
  }

  if (gameType === 'emergency_game') {
    const emergencyFundInr = Number(payload.emergencyFundInr ?? 25000);
    const expenseInr = Number(payload.unexpectedExpenseInr ?? 18000);
    const actionChoice = String(payload.actionChoice || 'use_emergency_fund');

    let consequence = '';
    let scorePct = 80;
    if (actionChoice === 'use_emergency_fund') {
      if (emergencyFundInr >= expenseInr) {
        scorePct = 100;
        const left = emergencyFundInr - expenseInr;
        consequence = `You paid the ₹${roundInr(expenseInr)} unexpected bill without borrowing or selling investments early. Remaining buffer: ₹${roundInr(left)}—rebuild it over the next few months.`;
      } else {
        scorePct = 65;
        consequence = `Your ₹${roundInr(emergencyFundInr)} emergency buffer only covered part of the ₹${roundInr(expenseInr)} shock. This demonstrates why aiming for 3–6 months of expenses prevents debt.`;
      }
    } else if (actionChoice === 'high_interest_loan') {
      scorePct = 40;
      const interestCost = roundInr(expenseInr * 0.24);
      consequence = `Using a 24% high-interest credit loan avoids touching savings now, but adds ~₹${interestCost} in annual interest drag if unpaid quickly.`;
    } else {
      scorePct = 55;
      consequence = 'Breaking long-term investments during a temporary dip locks in potential market losses and interrupts compounding.';
    }

    return {
      gameType: 'emergency_game',
      actionChoice,
      scorePct,
      feedback: consequence,
      disclaimer: MANDATORY_FINANCE_DISCLAIMER
    };
  }

  if (gameType === 'risk_return_game') {
    const selectedProfile = String(payload.selectedProfile || 'balanced_index');
    const goalYears = Math.max(1, Number(payload.goalYears || 5));
    let scorePct = 85;
    let feedback = '';

    if (selectedProfile === 'promised_30_monthly') {
      scorePct = 20;
      feedback = 'Warning sign! Anyone promising fixed 30% monthly returns carries extreme fraud or total-loss risk—legitimate market returns are never risk-free at high rates.';
    } else if (selectedProfile === 'single_volatile_stock' && goalYears <= 2) {
      scorePct = 45;
      feedback = 'Concentration + short 1–2 year horizon creates severe downside danger when your goal arrives.';
    } else if (selectedProfile === 'savings_only' && goalYears >= 10) {
      scorePct = 65;
      feedback = 'Low risk in nominal terms, yet over 10+ years, inflation significantly erodes purchasing power if returns lag inflation.';
    } else {
      scorePct = 95;
      feedback = `Thoughtful trade-off matching a ${goalYears}-year horizon with risk awareness—never chasing guaranteed "get-rich-quick" promises.`;
    }

    return {
      gameType: 'risk_return_game',
      selectedProfile,
      goalYears,
      scorePct,
      feedback,
      disclaimer: MANDATORY_FINANCE_DISCLAIMER
    };
  }

  throw new AppError('Unsupported financial decision game type.', 400, 'INVALID_GAME_TYPE');
}

module.exports = {
  MANDATORY_FINANCE_DISCLAIMER,
  calculateSipProjection,
  calculateInterestAndInflation,
  evaluateMutualFundComparison,
  simulatePortfolioAllocation,
  evaluateFinancialDecisionGame
};
