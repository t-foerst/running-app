package de.lauffreunde.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncLogicTest {
    private fun run(vararg secPerKm: Int): List<Piece> {
        var t = 0.0
        return secPerKm.flatMap { s -> List(10) { Piece(t, t + s / 10.0, 100.0).also { t += s / 10.0 } } }
    }

    @Test fun findsFastestStretch() {
        val b = Efforts.best(run(360, 360, 300, 300, 300, 300, 300, 360), 8000.0)
        assertEquals(300L, b["1000"])
        assertEquals(1500L, b["5000"])
        assertTrue("10000" !in b)
    }

    @Test fun exactLengthEqualsWholeRun() = assertEquals(1800L, Efforts.best(run(360, 360, 360, 360, 360), 5000.0)["5000"])

    @Test fun pausesCountAsTime() {
        val a = run(300, 300, 300)
        val b = a + run(300, 300).map { Piece(it.from + 1000, it.to + 1000, it.meters) }
        assertEquals(1600L, Efforts.best(b, 5000.0)["5000"])
        assertEquals(900L, Efforts.best(b, 5000.0)["3000"])
    }

    @Test fun rejectsCoarseOrMismatchingData() {
        assertTrue(Efforts.best(listOf(Piece(0.0, 3000.0, 10000.0)), 10000.0).isEmpty())
        assertTrue(Efforts.best(run(300, 300, 300), 6000.0).isEmpty())
    }

    @Test fun ignoresAdditionalTotalRecord() {
        val parts = run(300, 300)
        assertEquals(2000.0, Efforts.clean(parts + Piece(0.0, 600.0, 2000.0)).sumOf { it.meters }, 0.01)
    }

    @Test fun dropsImpossibleSpeeds() = assertTrue(Efforts.best(run(60, 300, 300), 3000.0)["1000"] == null)

    @Test fun groupsDuplicatesButKeepsSeparateRuns() {
        val g = Syncer.overlapGroups(listOf(0L to 3600L, 30L to 3650L, 3700L to 5000L), { it.first }, { it.second })
        assertEquals(listOf(2, 1), g.map { it.size })
    }
}
