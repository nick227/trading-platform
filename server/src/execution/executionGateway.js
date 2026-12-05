/** Compatibility facade: operational settlement belongs to the durable simulation processor. */
export async function settleScheduledSimulatedExecution(
  exec,
  {
    currentSession = null,
    prismaClient = null,
    engine = null,
    workerId = 'execution_gateway_sim'
  } = {}
) {
  // Compatibility facade only. Submission/cycle/page callers cannot fill orders.
  // The durable background processor owns all versioned operational settlement.
  return { status: 'deferred', id: exec.id,
    reason: exec.simulationContractVersion == null ? 'legacy_model_requires_review' : 'background_simulation_pending' }
}
