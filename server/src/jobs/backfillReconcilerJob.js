import prisma from '../loaders/prisma.js';
import metricsService from '../services/metricsService.js';

const BATCH_SIZE = 200

export async function runBackfillReconciler() {
  console.log('🔧 Backfill Reconciler - Finding Missing TradeMetricFacts');
  console.log('========================================================');
  
  try {
    let cursorId = null
    let totalChecked = 0
    let missingTotal = 0
    let successCount = 0
    let skipCount = 0
    let errorCount = 0

    while (true) {
      const batch = await prisma.execution.findMany({
        where: {
          status: 'filled',
          filledAt: { not: null }
        },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        select: {
          id: true,
          userId: true,
          portfolioId: true,
          botId: true,
          ticker: true,
          direction: true,
          quantity: true,
          price: true,
          filledPrice: true,
          filledQuantity: true,
          pnl: true,
          sourceType: true,
          sourceId: true,
          isManual: true,
          commission: true,
          fees: true,
          filledAt: true,
          submittedAt: true
        }
      });

      if (batch.length === 0) break
      totalChecked += batch.length
      cursorId = batch[batch.length - 1].id

      const batchIds = batch.map(e => e.id)
      const existingFacts = await prisma.tradeMetricFact.findMany({
        where: {
          eventType: 'fill',
          sourceExecutionId: { in: batchIds }
        },
        select: { sourceExecutionId: true }
      });

      const executionIdsWithFacts = new Set(existingFacts.map(f => f.sourceExecutionId));
      const missingBatch = batch.filter(exec => !executionIdsWithFacts.has(exec.id));
      missingTotal += missingBatch.length

      for (const exec of missingBatch) {
        try {
          await metricsService.processExecutionFill(exec);
          console.log(`✅ Reprocessed: ${exec.id} (${exec.ticker} ${exec.direction})`);
          successCount++;
        } catch (error) {
          if (error.message.includes('missing required userId') || error.message.includes('Missing userId')) {
            console.log(`⚠️  Skipped: ${exec.id} - missing userId (expected for losing trade)`);
            skipCount++;
          } else {
            console.error(`❌ Failed: ${exec.id} - ${error.message}`);
            errorCount++;
          }
        }
      }

      if (batch.length < BATCH_SIZE) break
    }

    console.log(`\n📊 Checked ${totalChecked} filled executions total`);
    if (missingTotal === 0) {
      console.log('✅ All executions have TradeMetricFacts - no backfill needed');
      return;
    }
    
    // Step 5: Verify results
    console.log('\n📋 Backfill Summary:');
    console.log('===================');
    console.log(`Total executions processed: ${missingExecutions.length}`);
    console.log(`✅ Successfully reprocessed: ${successCount}`);
    console.log(`⚠️  Skipped (missing userId): ${skipCount}`);
    console.log(`❌ Errors: ${errorCount}`);
    
    // Step 6: Final verification - check for remaining gaps
    const finalCheck = await prisma.$queryRaw`
      SELECT 
        COUNT(*) as total_executions,
        COUNT(DISTINCT tmf.sourceExecutionId) as executions_with_facts,
        COUNT(*) - COUNT(DISTINCT tmf.sourceExecutionId) as missing_facts
      FROM Execution e
      LEFT JOIN TradeMetricFact tmf ON e.id = tmf.sourceExecutionId 
      WHERE e.status = 'filled' AND e.filledAt IS NOT NULL
    `;
    
    const stats = finalCheck[0];
    console.log('\n🔍 Final Verification:');
    console.log('=====================');
    console.log(`Total filled executions: ${stats.total_executions}`);
    console.log(`Executions with TradeMetricFacts: ${stats.executions_with_facts}`);
    console.log(`Still missing facts: ${stats.missing_facts}`);
    
    if (stats.missing_facts === 0) {
      console.log('\n🎉 SUCCESS: All executions now have TradeMetricFacts!');
    } else {
      console.log(`\n⚠️  WARNING: ${stats.missing_facts} executions still missing TradeMetricFacts`);
      console.log('   These likely require manual intervention or userId fixes');
    }
    
  } catch (error) {
    console.error('❌ Backfill reconciler failed:', error);
  }
}
