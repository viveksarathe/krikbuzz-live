// Budget in millionths of a rupee. Rates are deliberately conservative
// ceilings per million tokens. Cached input is counted at the full rate.
const inputRate = 30;
const outputRate = 75;
const tokenLimits = new Map([
  ['sarvam-105b-conversations', 32768],
  ['sarvam-105b', 131072],
]);

export function budgetedSarvamRequest(pool, env = process.env, request = fetch) {
  const configured = env.SARVAM_BUDGET_INR ?? '500';
  const rupees = Number(configured);
  if (!/^[0-9]+$/.test(configured) || !Number.isSafeInteger(rupees) || rupees > 500) {
    throw new Error('SARVAM_BUDGET_INR must be a whole number between 0 and 500');
  }
  const limit = rupees * 1_000_000;

  return async (url, options) => {
    const { model, max_tokens: maxOutput } = JSON.parse(options.body);
    const maxInput = tokenLimits.get(model);
    if (!maxInput || !Number.isSafeInteger(maxOutput) || maxOutput < 1 || maxOutput > maxInput) {
      throw new Error('Sarvam request has no configured budget bounds');
    }
    const reservation = maxInput * inputRate + maxOutput * outputRate;
    const { rowCount } = await pool.query(`
      UPDATE sarvam_budget SET used_microrupees = used_microrupees + $1
      WHERE singleton AND used_microrupees + $1 <= $2`, [reservation, limit]);
    if (!rowCount) throw Object.assign(new Error('Sarvam application budget exhausted'), { status: 402 });

    // Keep the reservation when billing is uncertain, including transport
    // failures and successful responses with missing usage.
    const response = await request(url, options);
    if (!response.ok) return response;

    try {
      const { usage } = await response.clone().json();
      const input = usage?.prompt_tokens;
      const output = usage?.completion_tokens;
      if (!Number.isSafeInteger(input) || input < 0 || input > maxInput ||
          !Number.isSafeInteger(output) || output < 0 || output > maxOutput) return response;
      const refund = reservation - input * inputRate - output * outputRate;
      if (refund) await pool.query(`
        UPDATE sarvam_budget SET used_microrupees = used_microrupees - $1 WHERE singleton`, [refund]);
    } catch {
      // A missing report or interrupted refund leaves the reservation in place.
    }
    return response;
  };
}
