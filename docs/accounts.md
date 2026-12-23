# Accounts

Taproot sends requests through the Claude and Codex subscription accounts you add on the dashboard's **Accounts** page. Read [Terms of service](terms-of-service.md) before you add one.

## Sign in with a provider

1. On the **Accounts** page, select **Add account**.
2. Under **Sign in with a provider**, select Claude or Codex, then select **Open Link** to open the provider's sign-in page.
3. Sign in. The provider then sends you to a `http://localhost:...` address, which does not load.
4. Copy the full address from the address bar, paste it into **Paste the address you land on**, and select **Submit Callback URL**.

## Claude limits and resets

A Claude account's quota card, and its **Manage** sheet under **Quota and resets**, show three limits:

- **5-hour**: the rolling session limit. "No session open" means the next request starts one. Some accounts have no 5-hour limit; they show no 5-hour row, and their resets don't mention it.
- **Weekly · all models**: the weekly limit. The hatched part of its bar is what Fable used.
- **Fable**: Fable models count toward the weekly limit and may use up to half of it. The row shows how much of that allowance is left and how much more of the weekly limit Fable can use. At the cap, Fable stops, or runs on usage credits if you turned them on, and the other models keep working.

Below the limits, **Resets** lists the resets Anthropic gave the account, one row per kind, each with its own button:

- **Full reset** refills the 5-hour, weekly, and Fable limits.
- **Fable reset** gives back the weekly usage Fable spent this week and, while a 5-hour session is open, refills the 5-hour limit. With no Fable use this week it has nothing to give back, so its button is off.
- **5-hour reset** and **Weekly reset** refill that limit.
- **Other reset** is a kind taproot doesn't recognize. Its confirmation lists what Anthropic says it clears.

No reset moves the weekly reset day. When the account is at a limit, the reset that clears it comes first. When you hold two resets of a kind, its button uses the one that clears the fewest limits, then the one that expires first. Each button asks first and shows what will change. Only a clear answer from Anthropic settles a reset. When the answer is lost or unclear, the reset may have been spent, so the row offers **Retry the same claim** for 10 minutes, which resends the same request rather than spending another reset. **Details** lists every grant with its expiry.

## Use resets automatically

The **Resets** page spends a reset for you when every Claude account has run out, so a reset doesn't sit unused while clients are refused. It has a tab for each provider whose resets taproot manages, Claude for now.

Each reset has one setting:

- **Hold**: taproot spends it only if the expiry backstop would otherwise let it expire.
- **Use when out**: taproot spends it when no Claude account can serve and none comes back on its own within the hour. **Until** limits this to the next 6 hours, 24 hours, or 3 days; after that the reset goes back to Hold, and Discord says it wasn't needed.

Full and weekly resets start on **Use when out**, and Fable resets on **Hold**, because a Fable reset gives back only Fable's share of the week and lasts for months. When only the Fable limit is reached and clients ask for Fable, taproot uses a Fable reset set to Use when out, never a full one. Taproot waits while no client has sent a request in the last 10 minutes, and never spends a reset that would give back less than the minimum refill (a fifth of a week by default), as when the week resets within the hour anyway. The one exception is the expiry backstop, below. It may use a reset a few minutes before the last account runs out, at the current pace, so no request fails, when Anthropic allows that reset before the limit. Before it spends one, it reads every account's resets again, and it spends nothing while that read fails.

When several resets could go, taproot first uses one that can't be saved for later, because it expires before its account is likely to run out after its next weekly reset, then the one whose refill can be used fully before its week resets. A reset refills the limit but keeps the weekly reset day, so a reset used the day before the week resets gives one day of quota.

The **expiry backstop** spends a reset, whatever its setting, in the hour before it expires, when using it still gives back anything (at least 1% of a week) before the week resets. The minimum refill doesn't apply to it. It works only while automatic use is Live. A reset kept past its expiry is lost.

The page has one card for each kind of reset an account can still use, with how many are left. An account's resets of one kind are used one after another: the card shows what the next one gives back and when it expires, and changing its setting changes it for all of them. A reset granted later starts on its kind's default. Spent and expired resets are left out. An account's Fable and weekly resets are separate: either can be used first. A Fable reset gives back only what Fable used of the week, so on an account with no Fable use this week it says there is nothing to give back, even at the weekly limit. A full or weekly reset also carries a forecast. **Likely needed** means Claude may run out before the reset expires, **Claude is out** means it already has, and **Likely not needed** means it should last until then. The forecast is the **Pool empty** time on Accounts at that page's default settings, and only the first reset that outlasts it is tagged Likely needed. Pool empty counts the 5-hour limit too, and taproot spends a full or weekly reset only for the weekly one, so a tag doesn't promise that taproot will use that reset. A reset on **Hold** says so when holding it won't help. To use a reset yourself, select **Use now in Accounts** beside it, which opens that account's **Manage** sheet, and select **Redeem** there.

**Automatic use** is **Live** unless you turn it **Off**, which stops taproot from spending any reset on its own; Redeem still works. The line beside it says what taproot is doing now, **How it works** at the bottom of the page explains the whole policy with your settings, and **History** lists every reset used or refused, including the ones you redeemed.

## Upload an existing credential

To move a credential from another proxy, select **Add account**, then **Upload auth file**, and choose its JSON file.

Use each account with one proxy only. Claude rotates refresh tokens, so two proxies that refresh the same account sign each other out.

Taproot records each Codex token refresh in `auths/.codex-refresh/` before it sends it. Do not copy Codex credentials to another machine without that directory. A [backup](configuration.md#the-data-directory) includes it.
