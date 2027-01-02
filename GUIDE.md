# How to use it

Not set up yet? Start with the [README](README.md#set-up-your-computer). **Maps** and **Web** search work right away, without a computer.

## Touch

| Touch | Does |
|---|---|
| Swipe | Move in a list, or turn the page. On the map: zoom |
| One tap | Choose. In Listen, Ask and on the map: a short list of what you can do |
| Double tap | Leave. From deep inside, one page back; at most three and you are Home |
| Tap, then hold | Speak while you hold |

![Home](docs/pictures/home.png)

Home is where you switch. Listen and a route go on while you do something else, and the thing you left is already picked: one tap goes back. Right below it is its **Stop**.

## Listen

![Listen](docs/pictures/listen.png)

For a class, a meeting or your own talk. Answers over the whole width, a word card in the top line for some seconds, subtitles in a frame below.

- **Swipe down** to read on in a long answer, and after its end to see what was said. **Swipe up** goes back, then to older answers.
- **▼ drawing** next to an answer: swipe down to see it. It comes some seconds after the words.
- **On your phone** you can type a question and add photos, for example of an exercise on the board. The answer comes on the glasses.
- **One tap:** Strong answer, Stop and save, Stop and delete, Pause, Rest the lens. Delete waits five seconds; a tap takes it back.
- When you stop, a note is written. It goes to the folder you chose in Set up, which can be one in Obsidian (`"vault"` in `config.json`).
- Ask people before you listen to them. Some places and schools require it.

## Ask

![Ask](docs/pictures/ask.png)

Tap and talk. It is one chat that goes on until you start a new one: one more tap asks on, **swipe up** shows what was said before. **Swipe down** past the end of an answer for **Stronger answer**, **AI** (pick another one, the chat goes on), **Save** and **New chat**. Nothing is kept unless you save it. The strong AI can also draw.

On your phone you can type instead, and add up to three photos. They go to the AI you ask; this app does not keep them.

## Maps

![Maps](docs/pictures/maps.png)

Type the place on the phone, or with a computer on, say it. Or pick **Nearby**, **Homes** or **Places**. First time: **Try a pretend walk**.

The map is small and in the corner, streets are faint, and only your way is bright. Tap the map for:
- **Map:** both sides, left or right.
- **Words:** all, short, or none. Warnings always show.
- **Driving:** the small moving map, or one still arrow. Try both: a moving picture bothers some people in a car.

In a car it also shows the next stop sign, yield sign or traffic light beside your way.

It has no live traffic. Speed limits, cameras and signs come from volunteers and many are missing: no sign on the map does not mean there is none. Look at the road, not at the map.

## Notes

![Notes](docs/pictures/notes.png)

Newest first, then by class or meeting. Open one, tap, and ask about it. Notes are read, never changed.

## T3 Code

![T3 Code](docs/pictures/t3.png)

Your coding chats in [T3 Code](https://t3.codes), on the computer where it is open. Start one, read it, reply by voice, and **Allow** or **Deny** with your finger. A voice never answers an approval. Double-click **Connect T3** once for Allow and Deny, and again after 90 days.

## Web

![Web](docs/pictures/web.png)

In **Options**. Search, open a page as it looks or as words, or turn on **AI browsing** and let the AI read for you.

## "Hey Alt"

Off until you turn it on: **Options**, first row. It keeps the microphone on, so it uses battery. Everything also works by touch.

| Say "Hey Alt, ..." | Does |
|---|---|
| "start listening", "stop listening", "pause" | Listen |
| "close listening, don't save" | Ends it and throws the note away |
| "take me to the zoo", "find coffee", "the second one" | Maps |
| "stop the route", "zoom in" | On the map |
| "show my biology notes" | Notes |
| "new chat" | T3 Code. You then tap and say the task |
| "browse for ..." | AI browsing |
| "go home", "go back", "close the app" | Goes there |
| Any question | Ask answers |

Woken by accident? One tap closes it. Another name (Jarvis, Iris, Atlas): Options, Settings.

## Easier on your eyes and the battery

- In the Even app, **Display Adjustment**: distance **Far** for driving and class, brightness as low as you can still read. Brightness is what uses the most battery.
- **Pause** Listen in breaks. **Rest the lens** makes it dark while it goes on listening.

## More computers

Set up each one the same way and join the phone to each (**Add phone**). The app picks the quickest and stays with it until it is gone. `"main": true` in `config.json` makes one the first choice.
