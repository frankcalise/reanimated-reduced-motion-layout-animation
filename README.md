# `layout={LinearTransition}` keeps the old frame when Reduce Motion is on

A parent view changes the layout of a child view. The child view has the prop
`layout={LinearTransition}`. When the system Reduce Motion setting is on, the child view
keeps its old frame.

The shadow tree holds the new layout. Every measurement in JavaScript therefore reports
the correct position. Only the pixels are wrong.

This repository reproduces the defect on the iOS simulator. The defect also occurs on a
physical device.

## Screenshots

| Reduce Motion on, before the tap | Reduce Motion on, after the tap | Reduce Motion off, after the tap |
| --- | --- | --- |
| ![before](./screenshots/1-reduce-motion-on-before.png) | ![defect](./screenshots/2-reduce-motion-on-after-BUG.png) | ![correct](./screenshots/3-reduce-motion-off-after-OK.png) |

## Environment

| Item | Value |
| --- | --- |
| `react-native-reanimated` | 4.5.2 |
| `react-native-worklets` | 0.11.1 |
| `react-native` | 0.86.2 |
| `expo` | 57.0.16 |
| Architecture | Fabric (New Architecture) |
| JavaScript runtime | Hermes |
| Simulator | iPhone 17 Pro, iOS 26.4 |
| Device | iPhone 12 mini, iOS 26.6 |

Version 4.6.0 also contains the defect. Read [Status in version 4.6.0](#status-in-version-460).

## Steps to reproduce

1. Run `npm install`.
2. Set Reduce Motion to on. Run this command:
   ```bash
   xcrun simctl spawn booted defaults write com.apple.Accessibility ReduceMotionEnabled -bool true
   ```
3. Keep Prefer Cross-Fade Transitions off.
4. Run `npx expo run:ios`.
5. Tap the button `Add 240px paddingBottom to parent`.

The screen shows the value of `useReducedMotion()`. Read this value to confirm the
setting.

Reanimated reads the Reduce Motion value one time at bundle load. After you change the
setting, relaunch the app. A Fast Refresh does not read the new value.

## Expected result

Both boxes move up 240px. The grey box moves immediately. The blue box moves to the same
new position. The blue box does not animate, because Reduce Motion completes the
transition on the first frame at the target values.

## Actual result

Only the grey box moves. The blue box keeps its previous frame. The two boxes separate by
240px.

The blue box is the same as the grey box, with one difference. The blue box has the prop
`layout={LinearTransition.duration(200)}`.

To see the correct behavior, set `ReduceMotionEnabled` to `false`. Relaunch the app. Tap
the button. Both boxes then move, and the blue box animates.

The button changes the `paddingBottom` of the parent view. The button does not change the
style of either box. The layout change comes from the parent view.

Reanimated prints this warning in development mode:

```
WARN  [Reanimated] Reduced motion setting is enabled on this device. This warning is
visible only in the development mode. Some animations will be disabled by default.
```

This warning shows that Reanimated took the Reduce Motion branch. Reanimated disables the
animation, as the documented behavior requires. The defect is the frame that the view
keeps. The view keeps the old frame instead of the target frame.

## Where this occurs in an application

`KeyboardAvoidingView` from `react-native-keyboard-controller` changes the padding of its
subtree when `behavior="padding"`. Our application uses this component.

A chat composer in our application has the wrapper
`<Animated.View layout={LinearTransition.duration(200)}>`. When Reduce Motion is on, the
composer does not follow the keyboard. The user cannot read the text that the user types.

Two results from that investigation point to Reanimated and not to the keyboard library:

- The native keyboard events were correct. The `progress` value increased from 0 to 1
  across 24 events. The measured frame was correct. The calculated `paddingBottom` was
  equal to the keyboard height. The composer did not move.
- When Prefer Cross-Fade Transitions was also on, the composer moved. iOS forces a commit
  with its own relayout. When the keyboard closed, the composer stayed at the open
  position.

We removed the `layout` prop from that wrapper. The composer then moved correctly.

## Root cause

When Reduce Motion is on, `onStart` in `src/animation/util.ts` (line 497 to line 516) does
two actions:

- It sets `animation.current` to `animation.toValue`.
- It sets `animation.onFrame` to `() => true`.

The animation is therefore complete on its first frame.

```ts
if (animation.reduceMotion) {
  if (animation.toValue !== undefined) {
    animation.current = animation.toValue;
  } else {
    baseOnStart(animation, value, timestamp, previousAnimation);
  }
  animation.startTime = 0;
  animation.onFrame = () => true;
  return;
}
```

`src/layoutReanimation/animationsManager.ts` then starts the animation:

```ts
startObservingProgress(tag, value, scheduleFlush);
value.value = animation;
```

`startObservingProgress` adds a listener that calls `global._notifyAboutProgress`. The
assignment to `value.value` starts the animation. The animation callback then calls
`stopObservingProgress`, which calls `global._notifyAboutEnd`.

The Fabric commit path does not flush the first frame of an animation that completes
immediately. Native code then ends an animation that received no values. The mounted view
keeps the layout from before the change.

## Status in version 4.6.0

Version 4.6.0 does not change the four relevant paths:

| Path | 4.5.2 | 4.6.0 |
| --- | --- | --- |
| Reduce Motion branch | `animation/util.ts:497` | `animation/utilCommon.ts:475`, identical bytes |
| Native `LAYOUT` registration | `AnimatedComponent.tsx:422` | `AnimatedComponent.native.tsx`, same call, no reference to Reduce Motion in the file |
| `stopObservingProgress` | flushes no frame | same three lines |
| `start()` | `startObservingProgress`, then `value.value = animation` | same, with a batched `__frameTimestamp` wrapper |

## Proposed fix

Read [`proposed-fix.patch`](./proposed-fix.patch). We applied this patch to our
application and tested it on a device. We tested Reduce Motion on and Reduce Motion off.

The patch does not construct a final frame. When Reduce Motion suppresses a `LAYOUT`
transition, the patch clears the registration. Fabric then applies the layout with its
normal mount instruction.

The web implementation already does this action. Read `AnimatedComponent.tsx` line 297 in
version 4.6.0. The entering path at line 133 and the exiting path at line 167 do the same
action.

```ts
if (snapshot && this.props.layout) {
  if (getReducedMotionFromConfig(this.props.layout as CustomConfig)) {
    (this.props.layout as BaseAnimationBuilder).callbackV?.(true);
    return;
  }
  tryActivateLayoutTransition(...)
```

The `return` statement stops the web implementation before it takes over the mutation.
The native implementation has no equivalent statement. The patch adds one.

The patch has this scope:

- The patch changes `LAYOUT` transitions only. It does not change `ENTERING` or
  `EXITING`. Reanimated must still remove an exiting view with
  `_notifyAboutEnd(tag, removeView)`.
- `.reduceMotion(ReduceMotion.Never)` continues to animate.
- `ReduceMotion.Always` always skips the transition.
- `ReduceMotion.System` and an unspecified value read `ReducedMotionManager.jsValue`.
- When Reduce Motion is off, the behavior does not change.
- The patch clears the registration. The patch does not skip the call. No configuration
  from a previous render remains.

We wrote the patch against version 4.5.2. On `main`, the target file is
`AnimatedComponent.native.tsx`. The function `getReducedMotionFromConfig` is in the
`layoutReanimation/web` directory. A pull request against 4.6.0 must move this function to
a shared location.

## Questions for the maintainer

1. `_configureLayoutAnimation` returns early when `currentConfig` is equal to
   `previousConfig`. A change to Reduce Motion during a session therefore does not
   register again. Reanimated already reads the value one time at startup. A complete fix
   subscribes to `ReducedMotionManager`.
2. A custom `LayoutAnimationFunction` is a plain function, and it has no
   `getReduceMotion` method. For this function, the patch reads the system value and skips
   the transition. This behavior matches the `System` default. It also removes the choice
   from an author who handles Reduce Motion inside the function.

## Causes that we excluded

- `react-native-keyboard-controller` is not the cause. Its events, its frame measurement,
  and its calculated offset were correct. `automaticOffset` was on, and it detected the
  navigation header. The value of `frameY` was 107. The screen height was 812.
- A measurement error is not the cause. In Fabric, `measureInWindow()` reads the shadow
  tree and reports the new position. `getBoundingClientRect()` reads the shadow tree also.
  Neither method proves that a view moved. Only the pixels and the accessibility tree
  prove that a view moved.
