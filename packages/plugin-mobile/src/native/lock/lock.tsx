/**
 * The app's lock: a person turns it on, and the app then asks for them when it starts and when it
 * comes back. It hides the app; it does not encrypt anything (`../saved/` does).
 */
import * as ScreenCapture from 'expo-screen-capture'
import * as SecureStore from 'expo-secure-store'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import { AppState, BackHandler, Keyboard, Platform, StyleSheet, View } from 'react-native'
import { LOCK_AFTER_SECONDS } from '../config'
import { messageOf } from '../errors'
import { ON_THIS_PHONE } from '../saved/device'
import { useMobile } from '../session'
import { Button, ErrorText, Loading, Message } from '../ui'
import { askPerson, onPassed, PROOFS, type Proof, questionNow } from './ask-person'
import { FRESH, nextLock } from './lock-state'

/** Holds the id of the person who turned the lock on: the next one starts without it. */
const KEY = 'mobile.lock'

interface Lock {
  /** Null while the setting is being read. */
  on: boolean | null
  /** Nothing of the app shows now. A `Modal` of your own draws above the lock: close it on this. */
  covered: boolean
  locked: boolean
  /** Turns it on or off, after the person has passed it. */
  turn(on: boolean): Promise<Proof>
  /** Turns it off without asking, when the phone has nothing left to ask for. */
  drop(): Promise<void>
}

const Context = createContext<Lock | null>(null)

export function useLock(): Lock {
  const value = useContext(Context)
  if (!value) throw new Error('This belongs inside <MobileRoot>')
  return value
}

export function LockProvider({ children }: { children: ReactNode }) {
  const { config, state } = useMobile()
  const graceMs = (config.lockAfterSeconds ?? LOCK_AFTER_SECONDS) * 1000
  const [owner, setOwner] = useState<string | null | undefined>(undefined)
  const [shown, send] = useReducer(nextLock, FRESH)
  const person = state.status === 'signed-in' ? state.session.user.id : null
  const on = owner === undefined ? null : owner !== null && owner === person

  useEffect(() => {
    SecureStore.getItemAsync(KEY, ON_THIS_PHONE).then(setOwner, () => setOwner(null))
  }, [])

  const save = useCallback(async (next: string | null) => {
    if (next) await SecureStore.setItemAsync(KEY, next, ON_THIS_PHONE)
    else await SecureStore.deleteItemAsync(KEY, ON_THIS_PHONE)
    setOwner(next)
  }, [])

  useEffect(() => {
    if (owner && person && owner !== person) save(null)
  }, [owner, person, save])

  // Signing in is proof enough, however long the browser had the screen for it.
  const signedOut = state.status === 'signed-out'
  useEffect(() => {
    if (!signedOut) return
    return () => send({ type: 'passed', now: Date.now() })
  }, [signedOut])

  useEffect(() => onPassed(() => send({ type: 'passed', now: Date.now() })), [])

  useEffect(() => {
    const sub = AppState.addEventListener('change', now =>
      send(
        now === 'active'
          ? { type: 'back', now: Date.now(), graceMs }
          : { type: 'away', now: Date.now() }
      )
    )
    return () => sub.remove()
  }, [graceMs])

  // Android takes the picture for its recent apps before any cover is drawn. This blanks it, and
  // screenshots with it.
  useEffect(() => {
    if (!on) return
    ScreenCapture.preventScreenCaptureAsync(KEY).catch(() => {})
    if (Platform.OS === 'ios') ScreenCapture.enableAppSwitcherProtectionAsync().catch(() => {})
    return () => {
      ScreenCapture.allowScreenCaptureAsync(KEY).catch(() => {})
      if (Platform.OS === 'ios') ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {})
    }
  }, [on])

  const turn = useCallback(
    async (next: boolean) => {
      const proof = await askPerson(next ? 'Turn on the app lock' : 'Turn off the app lock')
      if (proof === 'passed') await save(next ? person : null)
      return proof
    },
    [person, save]
  )
  const drop = useCallback(() => save(null), [save])

  const value = useMemo(
    () => ({
      on,
      locked: on !== false && shown.locked,
      covered: on !== false && shown.covered,
      turn,
      drop,
    }),
    [on, shown, turn, drop]
  )
  return <Context value={value}>{children}</Context>
}

/** Nothing inside is even built until the first pass; after that it keeps its place, covered. */
export function LockGate({ children }: { children: ReactNode }) {
  const { on, locked, covered } = useLock()
  const entered = useRef(false)
  if (on === null) return <Loading />
  if (!locked) entered.current = true
  return (
    <>
      {entered.current ? (
        <View
          // Not only drawn over: a web page is otherwise still there for whatever reads the screen.
          style={{ flex: 1, opacity: covered ? 0 : 1 }}
          pointerEvents={covered ? 'none' : 'auto'}
          importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={covered}
        >
          {children}
        </View>
      ) : null}
      {covered ? (
        <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
          <Cover />
        </View>
      ) : null}
    </>
  )
}

function Cover() {
  const { config, signOut } = useMobile()
  const { locked, drop } = useLock()
  const [proof, setProof] = useState<Proof | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')

  const ask = useCallback(async () => {
    setProof(null)
    // Another action may be asking already, and its pass opens the app too.
    setProof(await (questionNow() ?? askPerson(`Open ${config.name}`)))
  }, [config.name])

  useEffect(() => {
    Keyboard.dismiss()
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp()
      return true
    })
    return () => back.remove()
  }, [])

  // Once each time the app comes to the front locked: after a "Cancel" the person asks again.
  useEffect(() => {
    if (!locked) return
    if (AppState.currentState === 'active') ask()
    const sub = AppState.addEventListener('change', now => {
      if (now === 'active' && !questionNow()) ask()
    })
    return () => sub.remove()
  }, [locked, ask])

  if (!locked) return <View style={{ flex: 1, backgroundColor: config.colors.background }} />
  if (proof === 'unavailable') {
    const leave = async () => {
      setLeaving(true)
      try {
        await signOut()
        await drop()
      } catch (problem) {
        setError(messageOf(problem))
        setLeaving(false)
      }
    }
    return (
      <Message
        title={`${config.name} is locked`}
        body={`This phone no longer has a ${PROOFS} to unlock the app with.`}
      >
        <Button label="Sign in again" busy={leaving} onPress={leave} />
        {error ? <ErrorText>{error}</ErrorText> : null}
      </Message>
    )
  }
  return (
    <Message title={`${config.name} is locked`}>
      <Button label="Unlock" onPress={ask} />
    </Message>
  )
}
