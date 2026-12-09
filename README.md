```sh
cat >renovate.json <<"EOF"
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["github>tautologicc/renovate-config"]
}
EOF
git add renovate.json
git commit -m 'deps: automate dependency updates'
git push
```
