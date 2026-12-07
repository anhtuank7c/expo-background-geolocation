package expo.modules.backgroundgeolocation

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Pure geofence paging ("infinite geofencing"): decides which of an unbounded
 * geofence set the OS should actually monitor, given its hard cap.
 *
 * Both platforms cap monitored regions (Android 100, iOS 20). When the app holds
 * more geofences than fit, we monitor the N nearest to the device plus one large
 * "proximity" fence enclosing them; exiting that proximity fence is the signal to
 * re-page to the new nearest N. This is that algorithm, with zero platform APIs
 * so it is unit-testable — the twin of `GeofencePager.swift`. Keep them in step.
 */
object GeofencePager {

    private const val EARTH_RADIUS_M = 6_371_000.0

    /** Floor for the proximity radius so a tight far-away cluster still re-pages sanely. */
    const val MIN_PROXIMITY_RADIUS_M = 150f

    /** The enclosing re-page fence: leaving it re-runs the pager. */
    data class Proximity(val latitude: Double, val longitude: Double, val radius: Float)

    data class Plan(
        /** The user geofences the OS should monitor this round (nearest first). */
        val monitored: List<GeofenceRecord>,
        /** The enclosing re-page fence, or null when every geofence fits the cap. */
        val proximity: Proximity?,
        /** Geofences newly monitored since `previouslyMonitored` (for geofenceschange). */
        val turnedOn: List<GeofenceRecord>,
        /** Identifiers no longer monitored since `previouslyMonitored`. */
        val turnedOff: List<String>,
    )

    /**
     * @param capacity user-fence slots available *when a proximity fence is also
     *   monitored* — i.e. the platform cap minus the stationary slot minus the
     *   proximity slot. The "everything fits" threshold is therefore
     *   `capacity + 1` (no proximity slot needed). Must be >= 1.
     * @param previouslyMonitored the identifiers the OS was monitoring before this
     *   plan, to compute the on/off split. Pass an empty set on a cold start.
     */
    fun plan(
        all: List<GeofenceRecord>,
        currentLatitude: Double,
        currentLongitude: Double,
        capacity: Int,
        previouslyMonitored: Set<String>,
    ): Plan {
        val monitored: List<GeofenceRecord>
        val proximity: Proximity?

        if (all.size <= capacity + 1) {
            // Fits even reserving only the stationary slot: monitor everything,
            // no proximity fence, so there is nothing to re-page against.
            monitored = all
            proximity = null
        } else {
            val sorted = all.sortedBy {
                distanceMetres(currentLatitude, currentLongitude, it.latitude, it.longitude)
            }
            monitored = sorted.take(capacity)
            // Re-page before the nearest *unmonitored* fence could be entered:
            // the proximity radius is the distance to that fence's near edge,
            // floored so a distant tight cluster does not yield a tiny fence.
            val nearestUnmonitored = sorted[capacity]
            val edge = distanceMetres(
                currentLatitude, currentLongitude,
                nearestUnmonitored.latitude, nearestUnmonitored.longitude,
            ) - nearestUnmonitored.radius
            proximity = Proximity(
                currentLatitude,
                currentLongitude,
                maxOf(MIN_PROXIMITY_RADIUS_M, edge),
            )
        }

        val monitoredIds = monitored.mapTo(mutableSetOf()) { it.identifier }
        return Plan(
            monitored = monitored,
            proximity = proximity,
            turnedOn = monitored.filter { it.identifier !in previouslyMonitored },
            turnedOff = (previouslyMonitored - monitoredIds).toList(),
        )
    }

    /**
     * No current fix yet: monitor everything if it fits, otherwise a best-effort
     * prefix with no proximity fence (we cannot rank by distance without a
     * centre). The caller re-pages once the first fix lands.
     */
    fun planWithoutLocation(
        all: List<GeofenceRecord>,
        capacity: Int,
        previouslyMonitored: Set<String>,
    ): Plan {
        val monitored = all.take(capacity + 1)
        val monitoredIds = monitored.mapTo(mutableSetOf()) { it.identifier }
        return Plan(
            monitored = monitored,
            proximity = null,
            turnedOn = monitored.filter { it.identifier !in previouslyMonitored },
            turnedOff = (previouslyMonitored - monitoredIds).toList(),
        )
    }

    private fun distanceMetres(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Float {
        val dLat = (lat2 - lat1) * PI / 180.0
        val dLon = (lon2 - lon1) * PI / 180.0
        val sinLat = sin(dLat / 2)
        val sinLon = sin(dLon / 2)
        val a = sinLat * sinLat +
            cos(lat1 * PI / 180.0) * cos(lat2 * PI / 180.0) * sinLon * sinLon
        val c = 2 * atan2(sqrt(a), sqrt(1 - a))
        return (EARTH_RADIUS_M * c).toFloat()
    }
}
