package de.lauffreunde.app

/** Ein Messabschnitt: von/bis in Sekunden, zurückgelegte Meter */
data class Piece(val from: Double, val to: Double, val meters: Double)

object Efforts {
    val DISTANCES = listOf(1000, 3000, 5000, 10000, 15000, 21097, 42195)

    /** Sortiert und entfernt Überlappungen: Manche Apps speichern Abschnitte und zusätzlich die Summe */
    fun clean(pieces: List<Piece>): List<Piece> {
        val out = ArrayList<Piece>()
        for (p in pieces.sortedWith(compareBy({ it.from }, { it.to }))) {
            if (p.to > p.from && (out.isEmpty() || p.from >= out.last().to - 0.5)) out.add(p)
        }
        return out
    }

    /**
     * Schnellste Teilstrecken innerhalb eines Laufs. Liefert nur etwas, wenn die Messwerte
     * fein genug sind und zur Gesamtdistanz passen; sonst rechnet die App mit dem Durchschnitt.
     */
    fun best(pieces: List<Piece>, total: Double): Map<String, Long> {
        val t = ArrayList<Double>()
        val d = ArrayList<Double>()
        var sum = 0.0
        val parts = clean(pieces)
        for (p in parts) {
            t.add(p.from); d.add(sum)
            sum += p.meters
            t.add(p.to); d.add(sum)
        }
        if (parts.size < 10 || parts.size < total / 500 || sum < total * 0.95 || sum > total * 1.05) return emptyMap()
        val out = LinkedHashMap<String, Long>()
        for (m in DISTANCES) {
            if (m > sum) break
            var best = Double.MAX_VALUE
            // Das Minimum liegt immer an einem Messpunkt, entweder am Anfang oder am Ende
            var j = 0
            for (i in d.indices) {
                while (j < d.size && d[j] < d[i] + m) j++
                if (j == d.size) break
                best = minOf(best, timeAt(t, d, j, d[i] + m) - t[i])
            }
            var i = 0
            for (k in d.indices) {
                if (d[k] < m) continue
                while (i + 1 < d.size && d[i + 1] <= d[k] - m) i++
                best = minOf(best, t[k] - timeAt(t, d, i + 1, d[k] - m))
            }
            // Schneller als jeder Weltrekord: Messfehler
            if (best >= m * 0.13 && best < Double.MAX_VALUE) out[m.toString()] = Math.round(best)
        }
        return out
    }

    /** Zeitpunkt, zu dem auf dem Stück vor Punkt j die Distanz x erreicht war */
    private fun timeAt(t: List<Double>, d: List<Double>, j: Int, x: Double): Double {
        if (j == 0) return t[0]
        val len = d[j] - d[j - 1]
        return if (len <= 0) t[j] else t[j - 1] + (t[j] - t[j - 1]) * (x - d[j - 1]) / len
    }
}
