import { apiRequest } from '../services/apiClient.js';
import { getCapabilitySnapshot } from '../offline/capabilityManager.js';
import { calcSipOffline } from '../offline/localAssessmentEngine.js';
import { enqueueOfflineEvent } from '../offline/syncManager.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inr(num) {
  return `₹${Math.round(Number(num) || 0).toLocaleString('en-IN')}`;
}

export function createFinanceStudioView(hostContainerId, { userId = null, onOpenMentor, onProgressUpdated }) {
  let subTab = 'modules'; // 'modules' | 'sip' | 'interest' | 'mutual_funds' | 'portfolio' | 'games'
  let homeData = null;

  // Live deterministic simulation state
  let sipInputs = { monthlyAmountInr: 2500, years: 10, annualReturnPct: 11, inflationPct: 6, frequency: 'monthly' };
  let sipResult = null;

  let intInputs = { principalInr: 20000, annualRatePct: 8, years: 10, compoundingPerYear: 1, inflationPct: 6 };
  let intResult = null;

  let mfSelection = { goalHorizon: 'long_7plus_y', riskTolerance: 'moderate', exploredFundIds: ['edu_index_50', 'edu_short_debt'], rationale: '' };
  let mfResult = null;

  let portInputs = {
    startingCapitalInr: 100000,
    allocation: { equityPct: 35, indexPct: 30, debtPct: 25, cashPct: 10 },
    scenarioId: 'market_decline'
  };
  let portResult = null;

  let budgetInputs = { monthlyIncomeInr: 30000, needsInr: 15000, wantsInr: 6000, savingsInr: 4000, emergencyInr: 3000, goalsInr: 2000 };
  let gameResult = null;
  let activeModuleBanner = null;

  function renderSipChartSvg(schedule = []) {
    if (!schedule.length) return '';
    const maxVal = Math.max(...schedule.map((r) => Math.max(r.estimatedValueInr, r.investedInr)), 1000) * 1.1;
    const ptsFor = (key) => schedule.map((r, i) => {
      const x = 62 + ((i + 1) / schedule.length) * 355;
      const y = 195 - (r[key] / maxVal) * 162;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    return `
      <svg viewBox="0 0 440 230" class="lab-bench-svg" style="max-height:230px;" role="img" aria-label="SIP Invested vs Estimated Value Chart">
        <line x1="62" y1="25" x2="62" y2="195" stroke="#4e4237" stroke-width="1.5"/>
        <line x1="62" y1="195" x2="422" y2="195" stroke="#4e4237" stroke-width="1.5"/>
        <text x="56" y="34" text-anchor="end" font-size="9" fill="#6e6053">${esc(inr(maxVal))}</text>
        <text x="56" y="114" text-anchor="end" font-size="9" fill="#6e6053">${esc(inr(maxVal / 2))}</text>
        <text x="56" y="198" text-anchor="end" font-size="9" fill="#6e6053">₹0</text>
        <polyline fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="5 3" points="62,195 ${ptsFor('investedInr')}"/>
        <polyline fill="none" stroke="#16a34a" stroke-width="2" stroke-dasharray="3 3" points="62,195 ${ptsFor('realPurchasingPowerInr')}"/>
        <polyline fill="none" stroke="#b86c39" stroke-width="2.6" points="62,195 ${ptsFor('estimatedValueInr')}"/>
        <text x="240" y="218" text-anchor="middle" font-size="10.5" font-weight="700" fill="#4e4237">Years (1 to ${schedule.length})</text>
        <text x="74" y="22" font-size="9.5" font-weight="700" fill="#b86c39">━ Estimated Value</text>
        <text x="195" y="22" font-size="9.5" font-weight="700" fill="#16a34a">┅ Real Value (Inflation Adj.)</text>
        <text x="345" y="22" font-size="9.5" font-weight="700" fill="#64748b">┅ Total Invested</text>
      </svg>
    `;
  }

  function renderInterestChartSvg(schedule = []) {
    if (!schedule.length) return '';
    const maxVal = Math.max(...schedule.map((r) => r.compoundInterestValueInr), 1000) * 1.1;
    const pts = (k) => schedule.map((r, i) => {
      const x = 62 + ((i + 1) / schedule.length) * 355;
      const y = 195 - (r[k] / maxVal) * 162;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `
      <svg viewBox="0 0 440 225" class="lab-bench-svg" style="max-height:220px;" role="img" aria-label="Compound Interest vs Simple Interest vs Idle Cash Real Purchasing Power">
        <line x1="62" y1="25" x2="62" y2="195" stroke="#4e4237" stroke-width="1.5"/>
        <line x1="62" y1="195" x2="422" y2="195" stroke="#4e4237" stroke-width="1.5"/>
        <polyline fill="none" stroke="#b86c39" stroke-width="2.6" points="${pts('compoundInterestValueInr')}"/>
        <polyline fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3" points="${pts('simpleInterestValueInr')}"/>
        <polyline fill="none" stroke="#dc2626" stroke-width="2" points="${pts('idleCashRealPowerInr')}"/>
        <text x="72" y="20" font-size="9.5" font-weight="700" fill="#b86c39">━ Compound</text>
        <text x="160" y="20" font-size="9.5" font-weight="700" fill="#2563eb">┅ Simple</text>
        <text x="235" y="20" font-size="9.5" font-weight="700" fill="#dc2626">━ Idle Cash Real Power</text>
      </svg>
    `;
  }

  function renderModulesHtml() {
    const mods = homeData.domains.finance.modules || [];
    return `
      <div class="stack-md">
        ${activeModuleBanner ? `<div class="alert alert--${activeModuleBanner.type}">${esc(activeModuleBanner.msg)}</div>` : ''}
        <div class="stack-md">
          ${mods.map((m) => `
            <article class="cnv-card stack-sm">
              <div class="cnv-card-title-row">
                <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                  <span class="cnv-support-pill cnv-pill--mild">${esc(m.level.toUpperCase())}</span>
                  ${m.completed ? '<span class="cnv-support-pill cnv-pill--minimal">Verified</span>' : ''}
                  <h3 class="cnv-card-title" style="margin:0;">${esc(m.title)}</h3>
                </div>
                <button type="button" class="btn btn--primary btn--sm" data-launch-sim="${esc(m.simulatorType)}">Open Simulator</button>
              </div>
              <div class="form-hint" style="margin:0; font-size:0.78rem;">${esc((m.topics || []).join(' · '))}</div>
              <p class="cnv-takeaway">${esc(m.explanation)}</p>

              ${m.conceptCheck ? `
                <form class="portal-callout stack-sm" data-fin-check="${esc(m.moduleId)}" data-act-id="${esc(m.conceptCheck.activityId)}">
                  <strong>Concept Check: ${esc(m.conceptCheck.question)}</strong>
                  <div class="stack-sm">
                    ${(m.conceptCheck.options || []).map((opt) => `
                      <label class="blk-quiz-opt" style="padding:0.35rem 0.55rem;">
                        <input type="radio" name="fchk_${esc(m.conceptCheck.activityId)}" value="${esc(opt)}" required />
                        <span style="font-size:0.86rem;">${esc(opt)}</span>
                      </label>
                    `).join('')}
                  </div>
                  <button type="submit" class="btn btn--secondary btn--sm" style="align-self:flex-start;">Verify Reasoning</button>
                </form>
              ` : ''}
            </article>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderSipHtml() {
    const s = sipResult;
    return `
      <div class="stack-md">
        <div class="portal-callout">
          <strong>Educational Disclaimer:</strong> All SIP calculations below use deterministic compound math for educational exploration only. Market returns fluctuate and are NEVER guaranteed.
        </div>

        <form id="${hostContainerId}-sip-form" class="portal-block lab-controls-grid">
          <div class="form-field">
            <label class="form-label">Monthly SIP Contribution (₹): <strong id="${hostContainerId}-sip-amt-lbl">${esc(inr(sipInputs.monthlyAmountInr))}</strong></label>
            <input name="monthlyAmountInr" type="range" min="500" max="50000" step="500" value="${sipInputs.monthlyAmountInr}" />
          </div>
          <div class="form-field">
            <label class="form-label">Duration (Years): <strong id="${hostContainerId}-sip-yr-lbl">${sipInputs.years} yrs</strong></label>
            <input name="years" type="range" min="1" max="30" step="1" value="${sipInputs.years}" />
          </div>
          <div class="form-field">
            <label class="form-label">Assumed Annual Return (%): <strong id="${hostContainerId}-sip-rt-lbl">${sipInputs.annualReturnPct}%</strong></label>
            <input name="annualReturnPct" type="range" min="0" max="20" step="0.5" value="${sipInputs.annualReturnPct}" />
          </div>
          <div class="form-field">
            <label class="form-label">Assumed Inflation (%) / Frequency</label>
            <div style="display:flex; gap:0.5rem;">
              <input name="inflationPct" class="form-input" type="number" min="0" max="15" step="0.5" value="${sipInputs.inflationPct}" style="max-width:90px;" />
              <select name="frequency" class="form-select">
                <option value="monthly" ${sipInputs.frequency === 'monthly' ? 'selected' : ''}>Monthly</option>
                <option value="quarterly" ${sipInputs.frequency === 'quarterly' ? 'selected' : ''}>Quarterly</option>
              </select>
            </div>
          </div>
          <div style="grid-column:1 / -1; display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="submit" class="btn btn--primary btn--sm">Calculate &amp; Plot SIP</button>
            <button type="button" id="${hostContainerId}-sip-save" class="btn btn--secondary btn--sm">Save to Finance Log </button>
            <button type="button" id="${hostContainerId}-fin-mentor" class="btn btn--ghost btn--sm">Ask AI Finance Mentor</button>
          </div>
        </form>

        ${s ? `
          <div class="lab-catalog-grid">
            <div class="portal-block"><strong>Total Invested</strong><div style="font-size:1.35rem; font-weight:700;">${esc(inr(s.summary.totalInvestedInr))}</div></div>
            <div class="portal-block"><strong>Estimated Value (Hypothetical)</strong><div style="font-size:1.35rem; font-weight:700; color:#995528;">${esc(inr(s.summary.estimatedValueInr))}</div></div>
            <div class="portal-block"><strong>Estimated Gain</strong><div style="font-size:1.35rem; font-weight:700; color:#15803d;">${esc(inr(s.summary.estimatedGainInr))}</div></div>
            <div class="portal-block"><strong>Real Purchasing Power</strong><div style="font-size:1.35rem; font-weight:700;">${esc(inr(s.summary.realPurchasingPowerInr))}</div></div>
          </div>

          <div class="lab-two-col">
            <div class="portal-block">${renderSipChartSvg(s.yearlySchedule)}</div>
            <div class="portal-block stack-sm">
              <strong>Duration Effect Comparison (@ ${sipInputs.annualReturnPct}% hypothetical)</strong>
              <table class="lab-obs-table">
                <thead><tr><th>Duration</th><th>Invested</th><th>Estimated Value</th><th>Gain</th></tr></thead>
                <tbody>
                  ${(s.durationComparisons || []).map((c) => `
                    <tr><td>${c.years} yrs</td><td>${esc(inr(c.investedInr))}</td><td>${esc(inr(c.estimatedValueInr))}</td><td>${esc(inr(c.estimatedGainInr))}</td></tr>
                  `).join('')}
                </tbody>
              </table>
              <div class="form-hint"><code>${esc(s.formula)}</code></div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderInterestHtml() {
    const r = intResult;
    return `
      <div class="stack-md">
        <form id="${hostContainerId}-int-form" class="portal-block lab-controls-grid">
          <div class="form-field"><label class="form-label">Principal Amount (₹)</label><input class="form-input" name="principalInr" type="number" min="100" value="${intInputs.principalInr}" /></div>
          <div class="form-field"><label class="form-label">Annual Rate (%)</label><input class="form-input" name="annualRatePct" type="number" min="0" max="30" step="0.5" value="${intInputs.annualRatePct}" /></div>
          <div class="form-field"><label class="form-label">Years</label><input class="form-input" name="years" type="number" min="1" max="35" value="${intInputs.years}" /></div>
          <div class="form-field"><label class="form-label">Annual Inflation (%)</label><input class="form-input" name="inflationPct" type="number" min="0" max="20" step="0.5" value="${intInputs.inflationPct}" /></div>
          <div style="grid-column:1 / -1; display:flex; gap:0.5rem;">
            <button type="submit" class="btn btn--primary btn--sm">Compare Simple, Compound &amp; Inflation</button>
            <button type="button" id="${hostContainerId}-fin-mentor" class="btn btn--ghost btn--sm">Ask AI Finance Mentor</button>
          </div>
        </form>

        ${r ? `
          <div class="lab-catalog-grid">
            <div class="portal-block"><strong>Compound Value</strong><div style="font-size:1.3rem;font-weight:700;color:#995528;">${esc(inr(r.summary.finalCompoundInr))}</div></div>
            <div class="portal-block"><strong>Simple Interest Value</strong><div style="font-size:1.3rem;font-weight:700;">${esc(inr(r.summary.finalSimpleInr))}</div></div>
            <div class="portal-block"><strong>Compounding Advantage</strong><div style="font-size:1.3rem;font-weight:700;color:#15803d;">+${esc(inr(r.summary.compoundingAdvantageInr))}</div></div>
            <div class="portal-block"><strong>Idle Cash Real Power</strong><div style="font-size:1.3rem;font-weight:700;color:#dc2626;">${esc(inr(r.summary.idleCashRealPowerInr))}</div></div>
          </div>
          <div class="portal-block">${renderInterestChartSvg(r.schedule)}</div>
        ` : ''}
      </div>
    `;
  }

  function renderMutualFundsHtml() {
    const funds = homeData.domains.finance.educationalMutualFunds || [];
    return `
      <div class="stack-md">
        <div class="portal-callout">
          <strong>Strictly Educational Fund Examples (Fictional Synthetic Data):</strong> Compare asset mix, Riskometer level, expense ratio, and horizon below. No fund is a recommended real-world product.
        </div>

        <div class="lab-catalog-grid">
          ${funds.map((f) => `
            <article class="cnv-card lab-exp-card">
              <div class="cnv-card-head">
                <div class="cnv-card-title-row">
                  <span class="cnv-support-pill cnv-pill--neutral">${esc(f.category)}</span>
                  <span class="cnv-support-pill cnv-pill--mild">${esc(f.riskometer)}</span>
                </div>
                <h3 class="cnv-card-title" style="margin:0.15rem 0 0;">${esc(f.name)}</h3>
                <div class="form-hint" style="margin:0; font-size:0.78rem;">Sample Example · Horizon: ${esc(f.recommendedHorizon)}</div>
              </div>
              <p class="cnv-takeaway">${esc(f.assetAllocation)}</p>
              <div class="clean-card-foot">
                <span class="form-hint" style="margin:0; font-size:0.78rem;">Expense ${f.expenseRatioPct}%</span>
                <span class="form-hint" style="margin:0; font-size:0.78rem;">Est. ${f.sampleAnnualizedIllustrationPct}% p.a.</span>
              </div>
            </article>
          `).join('')}
        </div>

        <form id="${hostContainerId}-mf-form" class="portal-block stack-sm">
          <strong>Mutual Fund Trade-Off &amp; Goal Analysis Exercise</strong>
          <div class="portal-grid">
            <div class="form-field">
              <label class="form-label">Hypothetical Goal Horizon</label>
              <select name="goalHorizon" class="form-select">
                <option value="short_1_2y" ${mfSelection.goalHorizon === 'short_1_2y' ? 'selected' : ''}>Short Term (1–2 Years)</option>
                <option value="medium_3_5y" ${mfSelection.goalHorizon === 'medium_3_5y' ? 'selected' : ''}>Medium Term (3–5 Years)</option>
                <option value="long_7plus_y" ${mfSelection.goalHorizon === 'long_7plus_y' ? 'selected' : ''}>Long Term (7+ Years)</option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">Your Risk Comfort</label>
              <select name="riskTolerance" class="form-select">
                <option value="low" ${mfSelection.riskTolerance === 'low' ? 'selected' : ''}>Low Volatility</option>
                <option value="moderate" ${mfSelection.riskTolerance === 'moderate' ? 'selected' : ''}>Moderate</option>
                <option value="high" ${mfSelection.riskTolerance === 'high' ? 'selected' : ''}>Can Tolerate Swings</option>
              </select>
            </div>
          </div>
          <div class="form-field">
            <label class="form-label">Explain which risks, time horizon, and expense ratio trade-offs you would consider:</label>
            <textarea name="rationale" class="form-input" rows="2" minlength="15" required placeholder="e.g., Over a 7-year horizon I can handle equity volatility, while a lower expense ratio index fund keeps fees small...">${esc(mfSelection.rationale)}</textarea>
          </div>
          <button type="submit" class="btn btn--primary btn--sm">Evaluate Financial Reasoning </button>
        </form>

        ${mfResult ? `<div class="alert alert--info"><strong>Score: ${mfResult.scorePct}/100</strong>: ${esc(mfResult.feedback)}</div>` : ''}
      </div>
    `;
  }

  function renderPortfolioHtml() {
    const scenarios = homeData.domains.finance.syntheticMarketScenarios || [];
    const a = portInputs.allocation;
    const sum = Number(a.equityPct) + Number(a.indexPct) + Number(a.debtPct) + Number(a.cashPct);
    const p = portResult;

    return `
      <div class="stack-md">
        <div class="portal-callout">
          <strong>₹1,00,000 Educational Simulation Credits:</strong> Allocate 100% across assets and stress-test under synthetic scenarios (not market forecasts).
        </div>

        <form id="${hostContainerId}-port-form" class="portal-block stack-sm">
          <div class="lab-controls-grid">
            <div class="form-field"><label class="form-label">Active Equity (%): <strong>${a.equityPct}%</strong></label><input name="equityPct" type="range" min="0" max="100" step="5" value="${a.equityPct}" /></div>
            <div class="form-field"><label class="form-label">Broad Index Funds (%): <strong>${a.indexPct}%</strong></label><input name="indexPct" type="range" min="0" max="100" step="5" value="${a.indexPct}" /></div>
            <div class="form-field"><label class="form-label">Debt / Fixed Income (%): <strong>${a.debtPct}%</strong></label><input name="debtPct" type="range" min="0" max="100" step="5" value="${a.debtPct}" /></div>
            <div class="form-field"><label class="form-label">Emergency Cash (%): <strong>${a.cashPct}%</strong></label><input name="cashPct" type="range" min="0" max="100" step="5" value="${a.cashPct}" /></div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <strong>Total Allocated: <span style="color:${sum === 100 ? '#15803d' : '#dc2626'};">${sum}%</span> / 100%</strong>
            </div>
            <select name="scenarioId" class="form-select" style="max-width:300px;">
              ${scenarios.map((sc) => `<option value="${esc(sc.id)}" ${portInputs.scenarioId === sc.id ? 'selected' : ''}>${esc(sc.label)}</option>`).join('')}
            </select>
            <div style="display:flex; gap:0.4rem;">
              <button type="submit" class="btn btn--primary btn--sm" ${sum !== 100 ? 'disabled' : ''}>Run Market Stress Simulation</button>
              <button type="button" id="${hostContainerId}-fin-mentor" class="btn btn--ghost btn--sm">Ask AI Mentor</button>
            </div>
          </div>
        </form>

        ${p ? `
          <div class="lab-catalog-grid">
            <div class="portal-block"><strong>Ending Portfolio</strong><div style="font-size:1.3rem;font-weight:700;">${esc(inr(p.summary.endingValueInr))} (${p.summary.netReturnPct > 0 ? '+' : ''}${p.summary.netReturnPct}%)</div></div>
            <div class="portal-block"><strong>Real Purchasing Power</strong><div style="font-size:1.3rem;font-weight:700;">${esc(inr(p.summary.realPurchasingPowerInr))}</div></div>
            <div class="portal-block"><strong>Diversification Score</strong><div style="font-size:1.3rem;font-weight:700;">${p.summary.diversificationScore}/100</div></div>
          </div>
          <div class="alert alert--info">${esc(p.scenario.description)} · <strong>Insight:</strong> ${esc(p.summary.concentrationWarning)}</div>
          <div class="portal-block">
            <table class="lab-obs-table">
              <thead><tr><th>Asset Class</th><th>Weight</th><th>Starting</th><th>Scenario Move</th><th>Ending Value</th></tr></thead>
              <tbody>
                ${(p.breakdown || []).map((b) => `
                  <tr><td>${esc(b.asset)}</td><td>${b.allocationPct}%</td><td>${esc(inr(b.startingInr))}</td><td>${b.scenarioReturnPct > 0 ? '+' : ''}${b.scenarioReturnPct}%</td><td>${esc(inr(b.endingInr))}</td></tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderGamesHtml() {
    return `
      <div class="stack-md">
        <div class="lab-two-col">
          <form id="${hostContainerId}-budget-form" class="portal-block stack-sm">
            <h3>Monthly Budget Challenge (₹30,000 Income)</h3>
            <p class="form-hint" style="margin:0;">Allocate ₹30,000 responsibly across Needs, Wants, Savings, Emergency Fund, and Goals.</p>
            <div class="form-field"><label class="form-label">Needs (Rent, Food, Utilities ₹)</label><input class="form-input" name="needsInr" type="number" min="0" value="${budgetInputs.needsInr}" /></div>
            <div class="form-field"><label class="form-label">Wants (Entertainment, Eating Out ₹)</label><input class="form-input" name="wantsInr" type="number" min="0" value="${budgetInputs.wantsInr}" /></div>
            <div class="form-field"><label class="form-label">Long-Term Savings / Investing ₹</label><input class="form-input" name="savingsInr" type="number" min="0" value="${budgetInputs.savingsInr}" /></div>
            <div class="form-field"><label class="form-label">Emergency Fund Cushion ₹</label><input class="form-input" name="emergencyInr" type="number" min="0" value="${budgetInputs.emergencyInr}" /></div>
            <div class="form-field"><label class="form-label">Specific Goal (Laptop / Education ₹)</label><input class="form-input" name="goalsInr" type="number" min="0" value="${budgetInputs.goalsInr}" /></div>
            <button type="submit" class="btn btn--primary btn--sm">Evaluate Monthly Budget </button>
          </form>

          <div class="stack-md">
            <form id="${hostContainerId}-emerg-form" class="portal-block stack-sm">
              <h3>Unexpected ₹18,000 Emergency Shock</h3>
              <p class="form-hint" style="margin:0;">A family laptop breaks right before exams. You have ₹25,000 in Emergency Savings and ₹40,000 in Long-Term Equity. How do you fund the ₹18,000 repair?</p>
              <select name="actionChoice" class="form-select">
                <option value="use_emergency_fund">Use Emergency Cash Buffer (then rebuild monthly)</option>
                <option value="high_interest_loan">Borrow on 24% annual-interest credit loan</option>
                <option value="sell_long_term_at_loss">Sell long-term investments during a market dip</option>
              </select>
              <button type="submit" class="btn btn--secondary btn--sm">Test Emergency Decision</button>
            </form>

            <form id="${hostContainerId}-risk-form" class="portal-block stack-sm">
              <h3>Risk &amp; Return Decision Challenge</h3>
              <p class="form-hint" style="margin:0;">Compare options for a 6-year education goal:</p>
              <select name="selectedProfile" class="form-select">
                <option value="balanced_index">Diversified Index + Debt Mix matched to 6-year horizon</option>
                <option value="promised_30_monthly">An app promising "guaranteed 30% return every month"</option>
                <option value="single_volatile_stock">Put 100% into one speculative rumor stock</option>
                <option value="savings_only">Keep 100% idle cash at 0% for 12 years</option>
              </select>
              <button type="submit" class="btn btn--secondary btn--sm">Check Trade-Off Outcome</button>
            </form>
          </div>
        </div>

        ${gameResult ? `
          <div class="alert alert--${gameResult.scorePct >= 70 ? 'success' : 'error'}">
            <strong>Decision Score: ${gameResult.scorePct}/100</strong>: ${esc(gameResult.feedback)}
          </div>
        ` : ''}
      </div>
    `;
  }

  function render(data) {
    homeData = data;
    const host = document.getElementById(hostContainerId);
    if (!host) return;

    host.innerHTML = `
      <div class="stack-md">
        <div class="skill-subnav">
          <button type="button" class="tutor-chip ${subTab === 'modules' ? 'lab-chip--active' : ''}" data-f-tab="modules">7 Finance Modules</button>
          <button type="button" class="tutor-chip ${subTab === 'sip' ? 'lab-chip--active' : ''}" data-f-tab="sip">SIP Simulator</button>
          <button type="button" class="tutor-chip ${subTab === 'interest' ? 'lab-chip--active' : ''}" data-f-tab="interest">Compound &amp; Inflation</button>
          <button type="button" class="tutor-chip ${subTab === 'mutual_funds' ? 'lab-chip--active' : ''}" data-f-tab="mutual_funds">Mutual Funds Lab</button>
          <button type="button" class="tutor-chip ${subTab === 'portfolio' ? 'lab-chip--active' : ''}" data-f-tab="portfolio">₹1L Portfolio Simulator</button>
          <button type="button" class="tutor-chip ${subTab === 'games' ? 'lab-chip--active' : ''}" data-f-tab="games">Budget &amp; Decision Games</button>
        </div>
        ${subTab === 'modules' ? renderModulesHtml() : ''}
        ${subTab === 'sip' ? renderSipHtml() : ''}
        ${subTab === 'interest' ? renderInterestHtml() : ''}
        ${subTab === 'mutual_funds' ? renderMutualFundsHtml() : ''}
        ${subTab === 'portfolio' ? renderPortfolioHtml() : ''}
        ${subTab === 'games' ? renderGamesHtml() : ''}
      </div>
    `;

    bindEvents(host);
  }

  async function runSip(save = false) {
    const cap = getCapabilitySnapshot();
    const runOfflineSip = async () => {
      sipResult = calcSipOffline(sipInputs);
      if (save && userId) {
        await enqueueOfflineEvent({
          userId,
          eventType: 'FINANCE_SIM_SAVED',
          targetId: 'sip_calculator',
          payload: { simulatorType: 'sip', inputs: sipInputs }
        }).catch(() => {});
        activeModuleBanner = { type: 'success', msg: 'SIP simulation saved locally and queued to sync.' };
      }
      render(homeData);
    };
    if (cap.level === 'offline') return runOfflineSip();
    try {
      const res = await apiRequest('/skills/finance/sip', {
        method: 'POST',
        body: JSON.stringify({ ...sipInputs, saveSnapshot: save })
      });
      sipResult = res.data.projection;
      if (save) await onProgressUpdated();
      else render(homeData);
    } catch (_) {
      await runOfflineSip();
    }
  }

  async function runInterest() {
    const res = await apiRequest('/skills/finance/interest-inflation', {
      method: 'POST',
      body: JSON.stringify(intInputs)
    });
    intResult = res.data.result;
    render(homeData);
  }

  async function runPortfolio(save = true) {
    const res = await apiRequest('/skills/finance/portfolio', {
      method: 'POST',
      body: JSON.stringify({ ...portInputs, saveSnapshot: save })
    });
    portResult = res.data.simulation;
    if (save) await onProgressUpdated();
    else render(homeData);
  }

  function bindEvents(host) {
    host.querySelectorAll('[data-f-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        subTab = btn.dataset.fTab;
        if (subTab === 'sip' && !sipResult) runSip(false).catch(() => {});
        else if (subTab === 'interest' && !intResult) runInterest().catch(() => {});
        else if (subTab === 'portfolio' && !portResult) runPortfolio(false).catch(() => {});
        else render(homeData);
      });
    });

    host.querySelectorAll('[data-launch-sim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sim = btn.dataset.launchSim;
        subTab = sim === 'interest_inflation' ? 'interest' : (['budget_game', 'emergency_game', 'risk_return_game'].includes(sim) ? 'games' : sim);
        if (subTab === 'sip' && !sipResult) runSip(false).catch(() => {});
        else if (subTab === 'interest' && !intResult) runInterest().catch(() => {});
        else if (subTab === 'portfolio' && !portResult) runPortfolio(false).catch(() => {});
        else render(homeData);
      });
    });

    host.querySelectorAll('[data-fin-check]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const modId = form.dataset.finCheck;
        const actId = form.dataset.actId;
        const checked = form.querySelector(`input[name="fchk_${actId}"]:checked`);
        if (!checked) return;
        const res = await apiRequest('/skills/lessons/complete-activity', {
          method: 'POST',
          body: JSON.stringify({
            domain: 'finance',
            pathId: 'finance',
            moduleId: modId,
            lessonId: modId,
            activityId: actId,
            answer: checked.value
          })
        });
        activeModuleBanner = { type: res.data.passed ? 'success' : 'error', msg: res.data.feedback };
        await onProgressUpdated();
      });
    });

    // SIP events
    const sipForm = document.getElementById(`${hostContainerId}-sip-form`);
    if (sipForm) {
      sipForm.querySelectorAll('input, select').forEach((inp) => {
        inp.addEventListener('input', () => {
          const fd = new FormData(sipForm);
          sipInputs = {
            monthlyAmountInr: Number(fd.get('monthlyAmountInr')),
            years: Number(fd.get('years')),
            annualReturnPct: Number(fd.get('annualReturnPct')),
            inflationPct: Number(fd.get('inflationPct')),
            frequency: fd.get('frequency')
          };
          const a = document.getElementById(`${hostContainerId}-sip-amt-lbl`);
          const y = document.getElementById(`${hostContainerId}-sip-yr-lbl`);
          const r = document.getElementById(`${hostContainerId}-sip-rt-lbl`);
          if (a) a.textContent = inr(sipInputs.monthlyAmountInr);
          if (y) y.textContent = `${sipInputs.years} yrs`;
          if (r) r.textContent = `${sipInputs.annualReturnPct}%`;
        });
      });
      sipForm.addEventListener('submit', (e) => { e.preventDefault(); runSip(false); });
    }
    document.getElementById(`${hostContainerId}-sip-save`)?.addEventListener('click', () => runSip(true));

    // Interest form
    document.getElementById(`${hostContainerId}-int-form`)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      intInputs = {
        principalInr: Number(fd.get('principalInr')),
        annualRatePct: Number(fd.get('annualRatePct')),
        years: Number(fd.get('years')),
        compoundingPerYear: 1,
        inflationPct: Number(fd.get('inflationPct'))
      };
      runInterest();
    });

    // Mutual funds evaluation
    document.getElementById(`${hostContainerId}-mf-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      mfSelection = {
        goalHorizon: fd.get('goalHorizon'),
        riskTolerance: fd.get('riskTolerance'),
        exploredFundIds: ['edu_index_50', 'edu_short_debt'],
        rationale: String(fd.get('rationale') || '')
      };
      const res = await apiRequest('/skills/finance/mutual-funds/evaluate', {
        method: 'POST',
        body: JSON.stringify(mfSelection)
      });
      mfResult = res.data.evaluation;
      await onProgressUpdated();
    });

    // Portfolio events
    const portForm = document.getElementById(`${hostContainerId}-port-form`);
    if (portForm) {
      portForm.querySelectorAll('input[type="range"], select').forEach((inp) => {
        inp.addEventListener('change', () => {
          const fd = new FormData(portForm);
          portInputs = {
            startingCapitalInr: 100000,
            allocation: {
              equityPct: Number(fd.get('equityPct')),
              indexPct: Number(fd.get('indexPct')),
              debtPct: Number(fd.get('debtPct')),
              cashPct: Number(fd.get('cashPct'))
            },
            scenarioId: fd.get('scenarioId')
          };
          render(homeData);
        });
      });
      portForm.addEventListener('submit', (e) => { e.preventDefault(); runPortfolio(true); });
    }

    // Decision Games
    document.getElementById(`${hostContainerId}-budget-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      budgetInputs = {
        monthlyIncomeInr: 30000,
        needsInr: Number(fd.get('needsInr')),
        wantsInr: Number(fd.get('wantsInr')),
        savingsInr: Number(fd.get('savingsInr')),
        emergencyInr: Number(fd.get('emergencyInr')),
        goalsInr: Number(fd.get('goalsInr'))
      };
      const res = await apiRequest('/skills/finance/decision-game', {
        method: 'POST',
        body: JSON.stringify({ gameType: 'budget_game', ...budgetInputs })
      });
      gameResult = res.data.outcome;
      await onProgressUpdated();
    });

    document.getElementById(`${hostContainerId}-emerg-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const res = await apiRequest('/skills/finance/decision-game', {
        method: 'POST',
        body: JSON.stringify({ gameType: 'emergency_game', emergencyFundInr: 25000, unexpectedExpenseInr: 18000, actionChoice: fd.get('actionChoice') })
      });
      gameResult = res.data.outcome;
      await onProgressUpdated();
    });

    document.getElementById(`${hostContainerId}-risk-form`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const res = await apiRequest('/skills/finance/decision-game', {
        method: 'POST',
        body: JSON.stringify({ gameType: 'risk_return_game', goalYears: 6, selectedProfile: fd.get('selectedProfile') })
      });
      gameResult = res.data.outcome;
      await onProgressUpdated();
    });

    document.getElementById(`${hostContainerId}-fin-mentor`)?.addEventListener('click', () => {
      onOpenMentor({
        domain: 'finance',
        simulatorType: subTab,
        inputs: subTab === 'sip' ? sipInputs : (subTab === 'portfolio' ? portInputs : intInputs),
        deterministicOutputs: subTab === 'sip' ? sipResult?.summary : (subTab === 'portfolio' ? portResult?.summary : intResult?.summary)
      });
    });
  }

  return { render };
}
