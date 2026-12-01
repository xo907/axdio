package com.xo.axdio

import com.xo.axdio.widget.WidgetSize
import com.xo.axdio.widget.widgetSize
import com.xo.axdio.widget.widgetTime
import org.junit.Assert.assertEquals
import org.junit.Test

class WidgetTest {
    @Test fun picksTheLayoutThatFits() {
        assertEquals(WidgetSize.MINI, widgetSize(130, 60))
        assertEquals(WidgetSize.COMPACT, widgetSize(320, 60))
        assertEquals(WidgetSize.COMPACT, widgetSize(320, 115))
        assertEquals(WidgetSize.SQUARE, widgetSize(160, 180))
        assertEquals(WidgetSize.WIDE, widgetSize(320, 180))
        assertEquals(WidgetSize.LARGE, widgetSize(320, 300))
    }

    @Test fun showsTimes() {
        assertEquals("", widgetTime(0))
        assertEquals("0:07", widgetTime(7_900))
        assertEquals("3:07", widgetTime(187_000))
        assertEquals("1:02:09", widgetTime(3_729_000))
    }
}
