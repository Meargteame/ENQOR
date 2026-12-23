# HVAC company list

What `/crm/find` searches: one small file per US state, plus `index.json.gz`. Built by `scripts/build-hvac-directory.py`.

**Source:** [Overture Maps Foundation](https://overturemaps.org), Places. Free to store and use commercially. Licences: CDLA Permissive 2.0 (Meta, Microsoft and others), Apache 2.0 (Foursquare, copyright 2024 Foursquare Labs, Inc., changed to this format), CC0 1.0 (AllThePlaces). Details: https://docs.overturemaps.org/attribution/

**Kept:** name, city, state, ZIP, rough position, business phone, website, business email, Facebook and Instagram pages. **Left out on purpose:** street addresses (small firms are often run from home) and personal-looking emails. National chains (the same name or website 20 times or more), makers' shops and parts counters are dropped too.

**Refresh:** Overture publishes a new release about once a month. On GitHub: Actions → "HVAC company list" → Run workflow, with the newest release name from https://docs.overturemaps.org/release-calendar/. It puts the new files on a branch called `data/hvac-refresh`; open a pull request from it to use them.
