# Decisions

## Who uses this

Two people. The first is an Aura Skincare customer who wants a quick answer about an order, and who may mix Hindi and English in one sentence. The second is the support manager. They choose how Aria speaks, read what happened on each call, and want to find the bad calls without listening to all of them.

I also thought about the person who takes over when Aria hands off a call. They see the customer, the order, the reason and a short summary, so the customer does not have to repeat the story.

## Three choices I made

**1. Three separate services, not one all-in-one voice model.** One service turns speech into text, one decides what to say, and one speaks. I rejected realtime voice models like Gemini Live, and ready-made platforms like Vapi. The manager must be able to set an exact speed from 0.7 to 1.3 during a call, and I needed a place between thinking and speaking to check the rules. The price is that pauses and interruptions had to be handled in our own code.

**2. The rules are in code, not in the prompt.** The easy way was to tell the AI "always ask before cancelling" and trust it. I rejected that, because a prompt is only a request. In this app the AI can ask to cancel an order, but the code refuses unless the caller is verified, the order is still Processing, and the customer has just said a clear yes.

**3. The AI does not mark calls alone.** For Section 4 I chose the call quality score. The easy way was to let the AI give the whole score. I rejected that, because an AI can invent a mistake. Code does the five checks it can prove. The AI does the four that need judgement. It must quote Aria's exact words, and every complaint is checked a second time before it costs marks.

## One thing the AI got wrong

I built this with an AI coding tool, Claude Code. All its tests passed, but when I made a real call on the live link, Aria went silent after I said "I want to cancel it". When I pressed End call, I got an error.

We tested four connections to my server next to three other services, over the same internet. My four froze at the same moment and the others did not, so the problem was on the hosting side. The AI's code had assumed that a connection either works or closes. It had no plan for one that just goes quiet.

Now the page notices within about three seconds and connects again. Aria says sorry, the line dropped, and carries on with the same call.

## What would break first with 50 calls at once

Today each server takes four calls and tells the next caller that the lines are busy. I did this on purpose, to protect the API credit.

Without that limit, the language model would break first. My Sarvam plan allows 60 requests a minute and one call uses about 10, so six calls fill it. Fifty calls need about 500. My own test with 36 scripted customers already hit this limit.

I would first move to a bigger plan. The voice service would be next, because every reply opens a new connection. I would keep those connections open and reuse them.
