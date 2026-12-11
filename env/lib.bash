# use_homebrew [prefix]
#
# Loads the Homebrew environment from the given prefix. Without one, uses the
# brew in PATH, or else the first brew found in the default prefixes.
use_homebrew() {
	local brew
	brew=$(command -v brew)
	(($#)) || set -- "${brew%/bin/brew}" "${HOMEBREW_PREFIX:-}" \
		/opt/homebrew /usr/local /home/linuxbrew/.linuxbrew "$HOME/.linuxbrew"

	local prefix
	for prefix; do
		if [[ -x $prefix/bin/brew ]]; then
			eval "$("$prefix/bin/brew" shellenv)"
			return
		fi
	done

	# Only a prefix given by the caller is worth complaining about.
	(($# > 1)) || {
		log_error "use_homebrew: brew not found in $1"
		return 1
	}
}

# use_ssh_agent [env_file]
#
# Points SSH_AUTH_SOCK at the ssh-agent recorded in env_file, which defaults
# to ~/.ssh/agent/env. Keeps that agent when it still answers, and otherwise
# starts a fresh one and records it.
use_ssh_agent() {
	has ssh-add || return 0
	has ssh-agent || return 0

	local env=${1:-$HOME/.ssh/agent/env}
	# shellcheck source=/dev/null
	source "$env" 2>/dev/null || unset SSH_AGENT_PID SSH_AUTH_SOCK

	# ssh-add -l answers with 0 when keys are loaded, 1 when none are, and
	# 2 when no agent is there.
	ssh-add -l >/dev/null 2>&1 || (($? == 1)) ||
		eval "$(
			umask 077
			mkdir -p "$(dirname "$env")"
			ssh-agent -s -t 1d | sed /^echo/d | tee "$env"
		)"
}

# use_git_signing <allowed_signers> [signing_key]
#
# Signs commits and tags with SSH. A relative allowed_signers path is resolved
# against the project root.
use_git_signing() {
	(($#)) || {
		log_error "use_git_signing: missing allowed_signers"
		return 1
	}
	has git || return 0
	git rev-parse --git-dir >/dev/null 2>&1 || return 0

	local signers=$1 key=${2:-}
	[[ $signers == /* ]] || signers=$PWD/$signers

	local -a settings=(
		commit.gpgSign=true
		tag.gpgSign=true
		gpg.format=ssh
		gpg.ssh.allowedSignersFile="$signers"
	)
	[[ -z $key ]] || settings+=(user.signingKey="$key")

	local -i n=${GIT_CONFIG_COUNT:-0}
	local setting
	for setting in "${settings[@]}"; do
		export "GIT_CONFIG_KEY_$n=${setting%%=*}" "GIT_CONFIG_VALUE_$n=${setting#*=}"
		n+=1
	done
	export GIT_CONFIG_COUNT=$n
}

# use_jj_signing <allowed_signers> [signing_key]
#
# Signs revisions with SSH when they are pushed. A relative allowed_signers path
# is resolved against the project root.
use_jj_signing() {
	(($#)) || {
		log_error "use_jj_signing: missing allowed_signers"
		return 1
	}
	has jj || return 0
	jj root >/dev/null 2>&1 || return 0

	local signers=$1 key=${2:-}
	[[ $signers == /* ]] || signers=$PWD/$signers

	jj config set --repo revsets.git-sign-on-push '~signed() & mine()'
	jj config set --repo signing.backend ssh
	jj config set --repo signing.backends.ssh.allowed-signers "$signers"
	jj config set --repo signing.behavior drop
	[[ -z $key ]] || jj config set --repo signing.key "$key"
	jj config set --repo ui.show-cryptographic-signatures true
}
