#!/usr/bin/env bash
# Submits Anthropic's use-case form for Amazon Bedrock, which an AWS account must send once before
# it can call Claude models older than Claude Opus 4.7, such as Claude Haiku 4.5. The console
# doesn't always show it; this sends it with the AWS CLI (2.27.42 or later).
#
#   AWS_PROFILE=<profile> evals/enrichment/submit-anthropic-form.sh
#
# It asks for each answer, shows the form, and sends it only after you confirm. Nothing is written
# to disk: the repository is public, and the answers are yours. The profile must be allowed
# bedrock:PutUseCaseForModelAccess; if vocab-app isn't, use an administrator's profile.
set -euo pipefail

export AWS_REGION="${AWS_REGION:-eu-central-1}"
profile="${AWS_PROFILE:-vocab-app}"
export AWS_PROFILE="$profile"

# Prints the stored form. AWS has been seen to keep it base64-encoded, under the CLI's own base64.
stored_form() {
  local data
  data=$(aws bedrock get-use-case-for-model-access --query formData --output text | base64 -d)
  if ! jq . <<<"$data" 2>/dev/null; then base64 -d <<<"$data" | jq .; fi
}

account=$(aws sts get-caller-identity --query Account --output text)
echo "Account $account, profile $profile, region $AWS_REGION."

if aws bedrock get-use-case-for-model-access >/dev/null 2>&1; then
  echo "This account has already submitted the form:"
  stored_form
  exit 0
fi

# Asks a question with a default; an empty answer takes the default.
ask() {
  local question=$1 default=$2 answer
  read -r -p "$question [$default]: " answer
  printf '%s' "${answer:-$default}"
}

echo
echo "Anthropic's form. Press Enter to take the answer in brackets."
company=$(ask "Company name, or your own name for a personal project" "")
website=$(ask "Website (a project URL is accepted for individual developers)" "https://vocab.logtion.app")
echo "Intended users: 0 = internal, 1 = external, 2 = both"
users=$(ask "Intended users" "0")
industry=$(ask "Industry" "Education")
use_cases=$(ask "Use cases" "Personal vocabulary-learning web app with a single user, the account owner. Claude translates English words that the owner looked up on a Kindle into Hungarian, listing their meanings from the most to the least common, using the book sentence as context. Low volume: a few thousand short requests a month.")

[[ -n $company ]] || { echo "A company or personal name is needed." >&2; exit 1; }
[[ $users =~ ^[012]$ ]] || { echo "Intended users must be 0, 1 or 2." >&2; exit 1; }

form=$(jq -n --arg companyName "$company" --arg companyWebsite "$website" --arg intendedUsers "$users" \
  --arg industryOption "$industry" --arg otherIndustryOption "" --arg useCases "$use_cases" \
  '{companyName: $companyName, companyWebsite: $companyWebsite, intendedUsers: $intendedUsers, industryOption: $industryOption, otherIndustryOption: $otherIndustryOption, useCases: $useCases}')

echo
echo "The form for account $account:"
echo "$form" | jq .
read -r -p "Send it to AWS and Anthropic? [y/N] " confirm
[[ $confirm == [yY] ]] || { echo "Not sent."; exit 1; }

# The CLI takes the blob as base64.
aws bedrock put-use-case-for-model-access --form-data "$(printf '%s' "$form" | base64 -w0)"
echo "Sent. AWS stores it as:"
stored_form
echo
echo "Claude Haiku 4.5 may take up to 15 minutes to accept calls. Then try:"
echo "  AWS_PROFILE=vocab-app pnpm --filter @vocab/enrichment-evals trial --limit 2 --models haiku-4.5"
