package com.xo.axdio.chat

/**
 * A small JSON reader and writer for private messages.
 *
 * Signatures are made over JSON text, so it has to come out byte for byte like the web player's (web/app/social.js):
 * [canon] sorts object keys the way JavaScript does (by UTF-16 code units) and writes strings and numbers like
 * JSON.stringify. Objects read here are [LinkedHashMap]s (key order kept), arrays are [List]s, whole numbers are
 * [Long]s, other numbers [Double]s, and JSON null is Kotlin null.
 */
object Json {
    fun parse(text: String): Any? {
        val r = Reader(text)
        r.ws()
        val v = r.value()
        r.ws()
        if (r.i != text.length) throw IllegalArgumentException("Extra text after JSON at ${r.i}")
        return v
    }

    @Suppress("UNCHECKED_CAST")
    fun obj(text: String): Map<String, Any?> = parse(text) as? Map<String, Any?> ?: throw IllegalArgumentException("Not a JSON object")

    /** Like JSON.stringify: keys in insertion order. */
    fun stringify(v: Any?): String = StringBuilder().also { write(it, v, false) }.toString()

    /** The stable form everything signed goes through: keys sorted, like canon() in social.js. */
    fun canon(v: Any?): String = StringBuilder().also { write(it, v, true) }.toString()

    private fun write(sb: StringBuilder, v: Any?, sorted: Boolean) {
        when (v) {
            null -> sb.append("null")
            is String -> quote(sb, v)
            is Boolean -> sb.append(if (v) "true" else "false")
            is Int, is Long, is Short, is Byte -> sb.append(v.toString())
            is Double -> sb.append(num(v))
            is Float -> sb.append(num(v.toDouble()))
            is Number -> sb.append(num(v.toDouble()))
            is Map<*, *> -> {
                sb.append('{')
                val keys = v.keys.map { it.toString() }.let { if (sorted) it.sorted() else it }
                var first = true
                for (k in keys) {
                    if (!first) sb.append(',')
                    first = false
                    quote(sb, k)
                    sb.append(':')
                    write(sb, v[k], sorted)
                }
                sb.append('}')
            }
            is Iterable<*> -> {
                sb.append('[')
                var first = true
                for (x in v) { if (!first) sb.append(','); first = false; write(sb, x, sorted) }
                sb.append(']')
            }
            is Array<*> -> write(sb, v.asList(), sorted)
            else -> quote(sb, v.toString())
        }
    }

    /** Numbers as JavaScript prints them (whole numbers without ".0"; the protocol only signs whole numbers). */
    private fun num(d: Double): String {
        if (d.isNaN() || d.isInfinite()) return "null"
        if (d == Math.floor(d) && Math.abs(d) < 1e21) return if (Math.abs(d) < 9.007199254740992E15) d.toLong().toString() else java.math.BigDecimal(d).toPlainString()
        val s = d.toString()
        if (!s.contains('E')) return s
        // 1.0E-7 -> 1e-7, 1.5E22 -> 1.5e+22
        val (m, e) = s.split('E')
        val mant = if (m.endsWith(".0")) m.dropLast(2) else m
        return mant + "e" + (if (e.startsWith("-")) e else "+$e")
    }

    private fun quote(sb: StringBuilder, s: String) {
        sb.append('"')
        var i = 0
        while (i < s.length) {
            val c = s[i]
            when {
                c == '"' -> sb.append("\\\"")
                c == '\\' -> sb.append("\\\\")
                c == '\b' -> sb.append("\\b")
                c == '\u000C' -> sb.append("\\f")
                c == '\n' -> sb.append("\\n")
                c == '\r' -> sb.append("\\r")
                c == '\t' -> sb.append("\\t")
                c < ' ' -> sb.append("\\u").append(String.format("%04x", c.code))
                Character.isHighSurrogate(c) && i + 1 < s.length && Character.isLowSurrogate(s[i + 1]) -> { sb.append(c).append(s[i + 1]); i++ }
                Character.isSurrogate(c) -> sb.append("\\u").append(String.format("%04x", c.code))   // lone half, as JSON.stringify writes it
                else -> sb.append(c)
            }
            i++
        }
        sb.append('"')
    }

    private class Reader(val s: String) {
        var i = 0
        fun ws() { while (i < s.length && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t')) i++ }
        fun fail(what: String): Nothing = throw IllegalArgumentException("Bad JSON at $i: $what")
        fun value(): Any? {
            if (i >= s.length) fail("end of text")
            return when (val c = s[i]) {
                '{' -> obj()
                '[' -> arr()
                '"' -> str()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                else -> if (c == '-' || c in '0'..'9') number() else fail("unexpected '$c'")
            }
        }
        fun obj(): Map<String, Any?> {
            i++
            val m = LinkedHashMap<String, Any?>()
            ws()
            if (i < s.length && s[i] == '}') { i++; return m }
            while (true) {
                ws()
                if (i >= s.length || s[i] != '"') fail("expected a key")
                val k = str()
                ws()
                if (i >= s.length || s[i] != ':') fail("expected :")
                i++
                ws()
                m[k] = value()
                ws()
                if (i < s.length && s[i] == ',') { i++; continue }
                if (i < s.length && s[i] == '}') { i++; return m }
                fail("expected , or }")
            }
        }
        fun arr(): List<Any?> {
            i++
            val l = ArrayList<Any?>()
            ws()
            if (i < s.length && s[i] == ']') { i++; return l }
            while (true) {
                ws()
                l.add(value())
                ws()
                if (i < s.length && s[i] == ',') { i++; continue }
                if (i < s.length && s[i] == ']') { i++; return l }
                fail("expected , or ]")
            }
        }
        fun word(w: String, v: Any?): Any? { if (!s.startsWith(w, i)) fail("expected $w"); i += w.length; return v }
        fun number(): Any {
            val start = i
            if (s[i] == '-') i++
            while (i < s.length && s[i] in '0'..'9') i++
            var whole = true
            if (i < s.length && s[i] == '.') { whole = false; i++; while (i < s.length && s[i] in '0'..'9') i++ }
            if (i < s.length && (s[i] == 'e' || s[i] == 'E')) {
                whole = false; i++
                if (i < s.length && (s[i] == '+' || s[i] == '-')) i++
                while (i < s.length && s[i] in '0'..'9') i++
            }
            val t = s.substring(start, i)
            if (t == "-" || t.isEmpty()) fail("bad number")
            if (whole) t.toLongOrNull()?.let { return it }
            val d = t.toDouble()
            return if (d == Math.floor(d) && Math.abs(d) < 9.007199254740992E15) d.toLong() else d
        }
        fun str(): String {
            i++
            val sb = StringBuilder()
            while (true) {
                if (i >= s.length) fail("unterminated string")
                val c = s[i++]
                when {
                    c == '"' -> return sb.toString()
                    c == '\\' -> {
                        if (i >= s.length) fail("bad escape")
                        when (val e = s[i++]) {
                            '"' -> sb.append('"'); '\\' -> sb.append('\\'); '/' -> sb.append('/')
                            'b' -> sb.append('\b'); 'f' -> sb.append('\u000C'); 'n' -> sb.append('\n')
                            'r' -> sb.append('\r'); 't' -> sb.append('\t')
                            'u' -> {
                                if (i + 4 > s.length) fail("bad \\u escape")
                                sb.append(s.substring(i, i + 4).toIntOrNull(16)?.toChar() ?: fail("bad \\u escape"))
                                i += 4
                            }
                            else -> fail("bad escape \\$e")
                        }
                    }
                    c < ' ' -> fail("control character in string")
                    else -> sb.append(c)
                }
            }
        }
    }
}

/* Small typed readers for maps that came out of [Json.parse]. */
@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.map(k: String): Map<String, Any?>? = this[k] as? Map<String, Any?>
@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.list(k: String): List<Any?>? = this[k] as? List<Any?>
internal fun Map<String, Any?>.str(k: String): String? = this[k] as? String
internal fun Map<String, Any?>.long(k: String): Long? = (this[k] as? Number)?.let { if (it is Double && it != Math.floor(it)) null else it.toLong() }
