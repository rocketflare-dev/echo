/**
 * What is unread, and how a nudge moves it (`ChannelHint`): the web app and the phone app change the
 * numbers they hold and do not ask for the list again.
 */
import type { Channel } from './index'
import { channelTitle } from './names'

/** A muted conversation's ordinary messages do not count: only a mention there does. */
export const isUnread = (channel: Channel) =>
  (channel.unread && channel.notify !== 'muted') || channel.unreadMentions > 0

/** A muted one never moves up, even for a mention: it keeps its place and shows the count. */
export const goesFirst = (channel: Channel) => channel.notify !== 'muted' && isUnread(channel)

/** Channels by name, direct messages as the server sent them; in each, the ones `first` picks lead. */
export function inSections(items: Channel[], first: (channel: Channel) => boolean = goesFirst) {
  const rank = (channel: Channel) => (first(channel) ? 0 : 1)
  return {
    channels: items
      .filter(c => c.kind !== 'dm')
      .sort((a, b) => rank(a) - rank(b) || channelTitle(a).localeCompare(channelTitle(b))),
    directs: items.filter(c => c.kind === 'dm').sort((a, b) => rank(a) - rank(b)),
  }
}

/** A message arrived at `seq`. Sending reads the channel up to one's own message. */
export function withArrived(channel: Channel, seq: number, own: boolean): Channel {
  const lastSeq = Math.max(channel.lastSeq, seq)
  const lastReadSeq = own ? Math.max(channel.lastReadSeq, seq) : channel.lastReadSeq
  return { ...channel, lastSeq, lastReadSeq, unread: channel.isMember && lastSeq > lastReadSeq }
}

/** The reader has read up to `seq`. */
export const withRead = (channel: Channel, seq: number): Channel =>
  seq <= channel.lastReadSeq
    ? channel
    : { ...channel, lastReadSeq: seq, unread: channel.unread && seq < channel.lastSeq }
