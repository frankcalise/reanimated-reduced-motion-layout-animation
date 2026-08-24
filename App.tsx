import { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { LinearTransition, useReducedMotion } from "react-native-reanimated"

const SHIFT = 240

/**
 * Repro: a view with `layout={LinearTransition}` never commits its new frame when the
 * system Reduce Motion setting is on.
 *
 * The button changes the PARENT's `paddingBottom`. Neither box's own style changes - the
 * layout change arrives from above, which is what a `KeyboardAvoidingView` with
 * `behavior="padding"` does to its subtree when the keyboard opens.
 *
 * The grey box has no `layout` prop and always follows the new layout. The blue box is
 * identical except for `layout={LinearTransition.duration(200)}`. With Reduce Motion ON the
 * blue box stays where it was while the grey box moves, so the two visibly separate.
 */
export default function App() {
  const [shifted, setShifted] = useState(false)
  const reducedMotion = useReducedMotion()

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Reduce Motion vs. LinearTransition</Text>

        <Text style={styles.meta}>
          useReducedMotion(): <Text style={styles.value}>{String(reducedMotion)}</Text>
        </Text>

        <Text style={[styles.meta, reducedMotion && styles.warning]}>
          {reducedMotion
            ? "BUG: only the grey box moves. The blue box keeps its old frame."
            : "Baseline: both boxes move (grey instantly, blue animated over 200ms)."}
        </Text>

        <Pressable style={styles.button} onPress={() => setShifted((value) => !value)}>
          <Text style={styles.buttonText}>
            {shifted ? "Reset parent padding" : `Add ${SHIFT}px paddingBottom to parent`}
          </Text>
        </Pressable>

        <Text style={styles.hint}>
          Reanimated reads the Reduce Motion value once at bundle load - fully relaunch the app
          after changing the setting, a Fast Refresh is not enough.
        </Text>
      </View>

      {/* Only this container's paddingBottom changes. */}
      <View style={[styles.stage, { paddingBottom: shifted ? SHIFT : 0 }]}>
        <View style={styles.controlBox}>
          <Text style={styles.boxText}>no layout prop</Text>
          <Text style={styles.boxSubtext}>follows the new layout</Text>
        </View>

        <Animated.View layout={LinearTransition.duration(200)} style={styles.subjectBox}>
          <Text style={styles.boxText}>layout={"{LinearTransition}"}</Text>
          <Text style={styles.boxSubtext}>stuck under Reduce Motion</Text>
        </Animated.View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#ffffff",
    flex: 1,
  },
  header: {
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 72,
  },
  title: {
    fontSize: 20,
    fontWeight: "600",
  },
  meta: {
    color: "#3c3c43",
    fontSize: 14,
    lineHeight: 20,
  },
  value: {
    fontVariant: ["tabular-nums"],
    fontWeight: "700",
  },
  warning: {
    color: "#b3261e",
    fontWeight: "600",
  },
  hint: {
    color: "#6b6b70",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  button: {
    alignItems: "center",
    backgroundColor: "#1f6feb",
    borderRadius: 10,
    marginTop: 8,
    paddingVertical: 12,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
  stage: {
    flex: 1,
    gap: 12,
    justifyContent: "flex-end",
    paddingHorizontal: 20,
  },
  controlBox: {
    backgroundColor: "#d5d5da",
    borderRadius: 12,
    padding: 16,
  },
  subjectBox: {
    backgroundColor: "#9ec5fe",
    borderRadius: 12,
    padding: 16,
  },
  boxText: {
    fontSize: 15,
    fontWeight: "600",
  },
  boxSubtext: {
    color: "#3c3c43",
    fontSize: 13,
  },
})
