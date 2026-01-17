# Jira-to-PR MCP Server Usage Guide

## Quick Start

After running `./setup.sh` and restarting Claude Code:

### 1. Verify Tools Are Loaded

Ask Claude Code:
```
What jira-to-pr tools are available?
```

You should see 27 tools across Jira, Git/GitHub, and Workflow categories.

### 2. Test Jira Connection

```
Use jira_search_tickets with jql: "project = SCRUM"
```

Or fetch a specific ticket:
```
Use jira_fetch_ticket with ticketKey: "SCRUM-1"
```

### 3. Start a Workflow

```
Use workflow_start with:
  - ticketKey: "SCRUM-1"
  - repositoryPath: "/path/to/your/repo"
```

**With approval gates** (optional):
```
Use workflow_start with:
  - ticketKey: "SCRUM-1"
  - repositoryPath: "/path/to/your/repo"
  - requireApproval: ["planning", "pr_generation"]
```

### 4. Get Stage Instructions

After starting a workflow, get instructions for what to do:
```
Use workflow_get_instructions with workflowId: "<your-workflow-id>"
```

### 5. Check Workflow Status

```
Use workflow_status with workflowId: "<your-workflow-id>"
```

Or list all workflows:
```
Use workflow_list
```

---

## Complete Workflow Example

Here's a typical end-to-end workflow:

### Stage 1: Ticket Import
```
1. workflow_start → Creates workflow, returns workflow ID
2. jira_fetch_ticket → Import ticket details
3. jira_update_status → Move to "In Progress"
4. workflow_advance → Move to planning stage
```

### Stage 2: Planning
```
1. workflow_get_instructions → See what's needed
2. Analyze the ticket and codebase
3. Create a development plan
4. git_create_worktree → Create isolated worktree
5. workflow_update_context → Save worktree path and branch
6. workflow_advance → Move to implementation (or request approval first)
```

### Stage 3: Implementation
```
1. workflow_get_instructions → See implementation guidelines
2. Make code changes in the worktree
3. git_status → Check what changed
4. git_commit → Commit with ticket reference
5. workflow_advance → Move to QA verification
```

### Stage 4: QA Verification
```
1. Run tests
2. Verify acceptance criteria
3. jira_update_status → Move to "Ready for Review"
4. workflow_advance → Move to PR generation (or request approval)
```

### Stage 5: PR Generation
```
1. git_push → Push branch to remote
2. github_create_pr → Create pull request with Jira link
3. jira_add_comment → Add PR link to Jira ticket
4. jira_update_status → Move to "In Review"
5. workflow_advance → Complete the workflow
```

---

## MCP Tools Reference

### Jira Tools (6)

| Tool | Description | Key Parameters |
|------|-------------|----------------|
| `jira_fetch_ticket` | Fetch ticket with all details | `ticketKey` |
| `jira_update_status` | Transition ticket status | `ticketKey`, `targetStatus` |
| `jira_add_comment` | Add comment to ticket | `ticketKey`, `comment` |
| `jira_search_tickets` | Search with JQL | `jql`, `maxResults` |
| `jira_attach_file` | Upload attachment | `ticketKey`, `filePath` |
| `jira_get_transitions` | Get available transitions | `ticketKey` |

**Available Statuses:** Backlog, To Do, In Progress, Ready for Review, In Review, Done

### Git/GitHub Tools (7)

| Tool | Description | Key Parameters |
|------|-------------|----------------|
| `git_create_worktree` | Create isolated worktree | `ticketKey`, `repositoryPath`, `baseBranch` |
| `git_commit` | Stage and commit | `worktreePath`, `message`, `ticketKey` |
| `git_push` | Push to remote | `worktreePath`, `setUpstream` |
| `git_status` | Get file status | `worktreePath` |
| `git_cleanup_worktree` | Remove worktree | `repositoryPath`, `worktreePath`, `deleteBranch` |
| `github_create_pr` | Create pull request | `title`, `body`, `head`, `base`, `ticketKey` |
| `github_get_pr_status` | Check PR status | `prNumber` |

### Workflow Tools (14)

| Tool | Description | Key Parameters |
|------|-------------|----------------|
| `workflow_start` | Start new workflow | `ticketKey`, `repositoryPath`, `requireApproval` |
| `workflow_status` | Get workflow state | `workflowId` |
| `workflow_list` | List all workflows | `status`, `ticketKey`, `limit` |
| `workflow_advance` | Move to next stage | `workflowId`, `result` |
| `workflow_pause` | Pause workflow | `workflowId`, `reason` |
| `workflow_resume` | Resume workflow | `workflowId` |
| `workflow_update_context` | Update worktree/branch | `workflowId`, `worktreePath`, `branchName` |
| `workflow_record_failure` | Record stage failure | `workflowId`, `error` |
| `workflow_get_instructions` | Get stage instructions | `workflowId` |
| `workflow_request_approval` | Request human approval | `workflowId`, `requestedBy`, `artifacts` |
| `workflow_approve` | Approve request | `workflowId`, `reviewedBy`, `comments` |
| `workflow_reject` | Reject request | `workflowId`, `reviewedBy`, `reason` |
| `workflow_escalate` | Escalate to team | `workflowId`, `reason` |
| `workflow_resolve_escalation` | Resolve escalation | `workflowId`, `escalationId`, `resolution` |

---

## Workflow Stages & Jira Status Mapping

| Workflow Stage | Jira Status | Description |
|----------------|-------------|-------------|
| `ticket_import` | In Progress | Fetch and analyze ticket |
| `planning` | In Progress | Create development plan |
| `implementation` | In Progress | Write code in worktree |
| `qa_verification` | Ready for Review | Test and verify |
| `pr_generation` | Done | Create PR, complete workflow |

---

## Approval Gates

Request approval before advancing from any stage:

```
Use workflow_request_approval with:
  - workflowId: "<id>"
  - requestedBy: "claude-code"
  - artifacts: [
      {
        type: "plan",
        name: "Development Plan",
        content: "Summary of planned changes..."
      }
    ]
```

Approve or reject:
```
Use workflow_approve with workflowId, reviewedBy, comments
Use workflow_reject with workflowId, reviewedBy, reason
```

---

## Escalation

Escalate when stuck or need senior review:

```
Use workflow_escalate with:
  - workflowId: "<id>"
  - reason: "Implementation blocked by unclear requirements"
```

Escalations are automatically triggered after max retries (default: 3).

---

## Troubleshooting

### "Workflow not found"
- Check the workflow ID is correct
- Use `workflow_list` to see all workflows

### "Transition not available"
- Use `jira_get_transitions` to see available transitions
- Jira workflows may have restrictions on allowed transitions

### "Database connection failed"
- Ensure PostgreSQL is running
- Check DATABASE_URL in your `.env`

### "GitHub API error"
- Verify GITHUB_TOKEN has repo permissions
- Check GITHUB_OWNER and GITHUB_REPO are correct

---

## Configuration

All settings are in `.env` and `~/.claude/claude_desktop_config.json`:

```env
# Jira
JIRA_BASE_URL=https://your-org.atlassian.net
JIRA_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-api-token

# GitHub
GITHUB_TOKEN=ghp_...
GITHUB_OWNER=your-org
GITHUB_REPO=your-repo

# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/jira_to_pr_workflow

# Workflow
WORKTREE_BASE_PATH=/tmp/jira-worktrees
MAX_RETRIES=3
```
