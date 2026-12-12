package app.stride.tracker

import org.junit.Assert.assertEquals
import org.junit.Test

class StrideMathTest {
    @Test
    fun activeMinutes_matchesBuildPlanFormula() {
        assertEquals(0, StrideDatabaseHelper.calcActiveMinutes(0))
        assertEquals(1, StrideDatabaseHelper.calcActiveMinutes(80))
        assertEquals(114, StrideDatabaseHelper.calcActiveMinutes(14620))
    }
}
