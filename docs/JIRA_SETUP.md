# Jira Setup Guide for Jira-to-PR MCP Server

This guide walks you through setting up Jira Cloud to work with the Jira-to-PR MCP Server.

## Prerequisites

- A valid email address
- Admin access to create/configure a Jira project (or ability to request it)

## Step 1: Create Atlassian Account & Jira Cloud Instance

If you don't already have Jira:

1. Go to [https://www.atlassian.com/software/jira/free](https://www.atlassian.com/software/jira/free)
2. Click **Get it free** to start the free tier (up to 10 users)
3. Sign up with your email or use Google/Microsoft SSO
4. Create your site (e.g., `your-company.atlassian.net`)
5. Select **Jira Software** when prompted

## Step 2: Create a Project

1. From the Jira dashboard, click **Projects** → **Create project**
2. Select **Scrum** or **Kanban** template (Scrum recommended for sprint-based work)
3. Choose **Team-managed** (simpler) or **Company-managed** (more control)
4. Enter project details:
   - **Name**: e.g., "Engineering Tasks"
   - **Key**: e.g., "ENG" (this becomes your ticket prefix like ENG-123)
5. Click **Create**

## Step 3: Configure Workflow Statuses

The MCP server expects these statuses: **To Do**, **In Progress**, **Code Review**, **QA**, **Done**

### For Team-Managed Projects:

1. Go to **Project Settings** → **Board** → **Columns**
2. Add/rename columns to match:
   - `To Do`
   - `In Progress`
   - `Code Review`
   - `QA`
   - `Done`
3. Drag to reorder if needed

### For Company-Managed Projects:

1. Go to **Project Settings** → **Workflows**
2. Click on your workflow → **Edit**
3. Add these statuses if missing:
   - Click **Add status** for each: `Code Review`, `QA`
4. Create transitions between statuses:
   ```
   To Do → In Progress → Code Review → QA → Done
   ```
5. Publish the workflow

### Workflow Mapping Reference

| Workflow Stage    | Jira Status     |
|-------------------|-----------------|
| ticket_import     | In Progress     |
| planning          | In Progress     |
| implementation    | In Progress     |
| qa_verification   | Code Review/QA  |
| pr_generation     | Done            |

## Step 4: Generate API Token

1. Go to [https://id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens)
2. Click **Create API token**
3. Enter a label: e.g., "jira-to-pr-mcp"
4. Click **Create**
5. **Copy the token immediately** (you won't see it again!)

## Step 5: Get Your Configuration Values

You'll need these values for the setup script:

| Value | Where to Find It | Example |
|-------|------------------|---------|
| **JIRA_BASE_URL** | Your Jira site URL | `https://your-company.atlassian.net` |
| **JIRA_EMAIL** | Your Atlassian account email | `developer@company.com` |
| **JIRA_API_TOKEN** | From Step 4 | `ATATT3xFfGF0...` |

## Step 6: Verify Your Setup

Test your API credentials with curl:

```bash
curl -u your-email@company.com:YOUR_API_TOKEN \
  -X GET \
  -H "Content-Type: application/json" \
  "https://your-company.atlassian.net/rest/api/3/myself"
```

You should see your user profile JSON returned.

## Step 7: Create a Test Ticket

1. In your Jira project, click **Create**
2. Fill in:
   - **Summary**: "Test ticket for workflow automation"
   - **Description**: Add details about what needs to be done
   - **Priority**: Medium
3. Click **Create**
4. Note the ticket key (e.g., `ENG-1`)

## Optional: Custom Fields

### Acceptance Criteria Field

To add acceptance criteria support:

1. Go to **Project Settings** → **Fields**
2. Click **Add field** → **Paragraph** (or use existing custom field)
3. Name it "Acceptance Criteria"
4. Add to your issue screens

### Story Points Field

1. Go to **Project Settings** → **Fields**
2. Add a **Number** field called "Story Points"
3. Add to your issue screens

## Troubleshooting

### "401 Unauthorized" Error
- Verify your email is correct (case-sensitive)
- Regenerate your API token
- Ensure you're using the API token, not your password

### "404 Not Found" Error
- Check your JIRA_BASE_URL doesn't have a trailing slash
- Verify the project key exists

### "403 Forbidden" Error
- Ensure your user has access to the project
- Check if the project is restricted to certain groups

### Transitions Not Available
- The MCP server matches transitions by name (case-insensitive)
- Run `jira_get_transitions` tool to see available transitions for a ticket
- Your workflow may need additional transitions added

## Security Best Practices

1. **Use a service account**: Create a dedicated Jira user for the MCP server
2. **Limit permissions**: Only grant access to necessary projects
3. **Rotate tokens**: Regenerate API tokens periodically
4. **Don't commit tokens**: The `.env` file is gitignored by default

## Running the Setup Script

Once you have your Jira credentials, run the setup script:

```bash
cd /Users/michaelwestbrooksii/Documents/LanaAI/jira-to-pr-mcp
./setup.sh
```

The script will prompt for your Jira configuration values.

## Testing with the MCP Tools

After setup, test the Jira integration in Claude Code:

```
# Fetch a ticket
Use jira_fetch_ticket with ticketKey: "ENG-1"

# Search for tickets
Use jira_search_tickets with jql: "project = ENG AND status = 'To Do'"

# Get available transitions
Use jira_get_transitions with ticketKey: "ENG-1"
```

## Next Steps

After Jira is configured:
1. Run `./setup.sh` to configure the MCP server
2. Restart Claude Code to load the new MCP server
3. Test with a real ticket using `workflow_start`
