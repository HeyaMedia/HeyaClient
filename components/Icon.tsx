import shuffle from "../assets/icons/shuffle.svg";
import more from "../assets/icons/more.svg";
import menu from "../assets/icons/menu.svg";
import keyboard from "../assets/icons/keyboard.svg";
import broadcast from "../assets/icons/broadcast.svg";
import calendar from "../assets/icons/calendar.svg";
import gauge from "../assets/icons/gauge.svg";
import user from "../assets/icons/user.svg";
import book from "../assets/icons/book.svg";
import podcast from "../assets/icons/podcast.svg";
import filters from "../assets/icons/filters.svg";
import settings from "../assets/icons/settings.svg";
import radio from "../assets/icons/radio.svg";
import grid from "../assets/icons/grid.svg";
import image from "../assets/icons/image.svg";
import libraryList from "../assets/icons/library-list.svg";
import libraryDetails from "../assets/icons/library-details.svg";
import headphones from "../assets/icons/headphones.svg";
import autopilot from "../assets/icons/autopilot.svg";
import party from "../assets/icons/party.svg";
import { Image, View } from "nsh";
import play from "../assets/icons/play.svg";
import pause from "../assets/icons/pause.svg";
import stop from "../assets/icons/stop.svg";
import search from "../assets/icons/search.svg";
import bookmark from "../assets/icons/bookmark.svg";
import check from "../assets/icons/check.svg";
import minus from "../assets/icons/minus.svg";
import plus from "../assets/icons/plus.svg";
import edit from "../assets/icons/edit.svg";
import info from "../assets/icons/info.svg";
import down from "../assets/icons/down.svg";
import left from "../assets/icons/left.svg";
import right from "../assets/icons/right.svg";
import back from "../assets/icons/back.svg";
import close from "../assets/icons/close.svg";
import hide from "../assets/icons/hide.svg";
import home from "../assets/icons/home.svg";
import movie from "../assets/icons/movie.svg";
import tv from "../assets/icons/tv.svg";
import anime from "../assets/icons/anime.svg";
import music from "../assets/icons/music.svg";
import musicVideo from "../assets/icons/music-video.svg";
import next from "../assets/icons/next.svg";
import prev from "../assets/icons/prev.svg";
import audio from "../assets/icons/audio.svg";
import captions from "../assets/icons/captions.svg";
import restart from "../assets/icons/restart.svg";
import sort from "../assets/icons/sort.svg";
import queue from "../assets/icons/queue.svg";
import repeat from "../assets/icons/repeat.svg";
import repeatOne from "../assets/icons/repeat-one.svg";
import heart from "../assets/icons/heart.svg";
import heartFilled from "../assets/icons/heart-filled.svg";
import volume from "../assets/icons/volume.svg";
import mute from "../assets/icons/mute.svg";
import thumbUp from "../assets/icons/thumb-up.svg";
import thumbDown from "../assets/icons/thumb-down.svg";
import moon from "../assets/icons/moon.svg";
import expand from "../assets/icons/expand.svg";
import equalizer from "../assets/icons/equalizer.svg";
import playNext from "../assets/icons/play-next.svg";
import skipBack from "../assets/icons/skip-back.svg";
import skipForward from "../assets/icons/skip-forward.svg";
import tag from "../assets/icons/tag.svg";
import plug from "../assets/icons/plug.svg";
import network from "../assets/icons/network.svg";
import transfer from "../assets/icons/transfer.svg";
import globe from "../assets/icons/globe.svg";
import server from "../assets/icons/server.svg";
import folder from "../assets/icons/folder.svg";
import users from "../assets/icons/users.svg";
import cast from "../assets/icons/cast.svg";
import devices from "../assets/icons/devices.svg";
import pin from "../assets/icons/pin.svg";
import share from "../assets/icons/share.svg";
import link from "../assets/icons/link.svg";
import lock from "../assets/icons/lock.svg";
import activity from "../assets/icons/activity.svg";
import { center, ink, tint, type TintName, tintWash } from "../theme";

const icons = {
  down,
  shuffle,
  user,
  book,
  podcast,
  filters,
  settings,
  radio,
  grid,
  image,
  libraryList,
  libraryDetails,
  headphones,
  autopilot,
  party,
  play,
  pause,
  stop,
  search,
  bookmark,
  check,
  minus,
  plus,
  edit,
  info,
  left,
  right,
  back,
  close,
  hide,
  home,
  movie,
  tv,
  anime,
  music,
  musicVideo,
  next,
  prev,
  audio,
  captions,
  restart,
  sort,
  queue,
  repeat,
  repeatOne,
  heart,
  heartFilled,
  volume,
  mute,
  thumbUp,
  thumbDown,
  moon,
  expand,
  equalizer,
  playNext,
  skipBack,
  skipForward,
  tag,
  plug,
  network,
  transfer,
  globe,
  server,
  folder,
  users,
  activity,
  cast,
  devices,
  pin,
  share,
  link,
  lock,
  more,
  menu,
  keyboard,
  broadcast,
  calendar,
  gauge,
};
export type SymbolName = keyof typeof icons;

/** An icon in the fixed color of its kind, on a soft tile of that color. */
export function KindIcon(p: { name: SymbolName; tint: TintName; size?: number }) {
  const size = () => p.size ?? 34;
  return (
    <View
      style={[center, {
        width: size(),
        height: size(),
        borderRadius: Math.round(size() * 0.28),
        backgroundColor: tintWash(p.tint),
      }]}
    >
      <Icon name={p.name} size={Math.round(size() * 0.55)} color={tint(p.tint)} />
    </View>
  );
}

export function Icon(props: { name: SymbolName; size?: number; color?: string }) {
  return (
    <Image
      src={icons[props.name]}
      accessibilityElementsHidden
      style={{
        width: props.size ?? 19,
        height: props.size ?? 19,
        tintColor: props.color ?? ink.text,
        objectFit: "contain",
      }}
    />
  );
}

/** The sign of each section of the app. */
export const sectionIcons = {
  Home: "home",
  Movies: "movie",
  TV: "tv",
  Music: "music",
  Books: "book",
  Podcasts: "podcast",
  Radio: "radio",
} satisfies Record<string, SymbolName>;
