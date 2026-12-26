package certidesk.sbci.online.feature.auth

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PortalTest {
    @Test fun institutePortalSupportsBothInstituteRoles() {
        assertTrue(Portal.Institute.accepts("institute_admin"))
        assertTrue(Portal.Institute.accepts("staff"))
        assertFalse(Portal.Institute.accepts("student"))
        assertFalse(Portal.Institute.accepts("super_admin"))
    }

    @Test fun otherPortalsAcceptOnlyTheirOwnServerRole() {
        assertTrue(Portal.Student.accepts("student"))
        assertTrue(Portal.SuperAdmin.accepts("super_admin"))
        assertFalse(Portal.Student.accepts("staff"))
        assertFalse(Portal.SuperAdmin.accepts("institute_admin"))
        assertFalse(Portal.SuperAdmin.accepts("unknown"))
    }
}
