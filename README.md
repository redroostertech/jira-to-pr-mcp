# Jira-to-PR MCP Server

An MCP (Model Context Protocol) Server that automates the complete workflow from Jira ticket to GitHub Pull Request, designed to work with Claude Code.

## Overview

This server provides 27 MCP tools that enable Claude Code to:
- Import and analyze Jira tickets
- Create isolated git worktrees for each ticket
- Guide implementation through a 5-stage workflow
- Handle human approval gates and escalations
- Generate GitHub PRs with automatic Jira linking

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         Claude Code                                  │
│                    (AI Assistant / Orchestrator)                     │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   │ MCP Protocol (stdio)
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     Jira-to-PR MCP Server                           │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────────┐  │
│  │ Jira Tools  │  │  Git Tools  │  │     Workflow Tools          │  │
│  │   (6)       │  │    (7)      │  │        (14)                 │  │
│  └──────┬──────┘  └──────┬──────┘  └─────────────┬───────────────┘  │
│         │                │                       │                   │
│  ┌──────▼──────┐  ┌──────▼──────┐  ┌─────────────▼───────────────┐  │
│  │ Jira Client │  │GitHub Client│  │     Workflow Engine         │  │
│  │             │  │Git Operations│  │  (State Machine + Approvals)│  │
│  └──────┬──────┘  └──────┬──────┘  └─────────────┬───────────────┘  │
│         │                │                       │                   │
└─────────┼────────────────┼───────────────────────┼───────────────────┘
          │                │                       │
          ▼                ▼                       ▼
    ┌──────────┐    ┌──────────┐           ┌──────────────┐
    │  Jira    │    │  GitHub  │           │  PostgreSQL  │
    │  Cloud   │    │   API    │           │   Database   │
    └──────────┘    └──────────┘           └──────────────┘
```

## Workflow Pipeline

```
┌─────────────────┐    ┌──────────┐    ┌────────────────┐    ┌─────────────────┐    ┌───────────────┐
│  ticket_import  │ → │ planning │ → │ implementation │ → │ qa_verification │ → │ pr_generation │
└─────────────────┘    └──────────┘    └────────────────┘    └─────────────────┘    └───────────────┘
       ↓                    ↓                  ↓                      ↓                     ↓
   In Progress         In Progress        In Progress          Ready for Review          Done
```

Each stage can:
- Require human approval (configurable)
- Auto-retry on failure (3x default)
- Escalate after retry threshold
- Provide execution instructions for Claude Code

## Requirements

- Node.js >= 20.0.0
- PostgreSQL >= 15
- Jira Cloud account with API token
- GitHub account with personal access token
- Claude Code

## Quick Start

### 1. Clone and Install

```bash
cd /path/to/jira-to-pr-mcp
npm install
```

### 2. Run Setup

```bash
./setup.sh
```

This will:
- Create `.env` from template and prompt for credentials
- Configure Claude Code (`~/.claude/claude_desktop_config.json`)
- Build the TypeScript project

### 3. Create Database

```bash
createdb jira_to_pr_workflow
```

### 4. Restart Claude Code

Restart Claude Code to load the new MCP server.

### 5. Verify Installation

Ask Claude Code:
```
What jira-to-pr tools are available?
```

## Usage

### Start a Workflow

```
Use workflow_start with:
  - ticketKey: "SCRUM-1"
  - repositoryPath: "/path/to/your/repo"
```

### With Approval Gates

```
Use workflow_start with:
  - ticketKey: "SCRUM-1"
  - repositoryPath: "/path/to/your/repo"
  - requireApproval: ["planning", "pr_generation"]
```

### Get Stage Instructions

```
Use workflow_get_instructions with workflowId: "<your-workflow-id>"
```

See [docs/USAGE.md](docs/USAGE.md) for complete usage guide.

## MCP Tools (27 Total)

### Jira Tools (6)
| Tool | Description |
|------|-------------|
| `jira_fetch_ticket` | Fetch ticket with attachments, comments, acceptance criteria |
| `jira_update_status` | Transition ticket status |
| `jira_add_comment` | Add comment to ticket |
| `jira_search_tickets` | Search using JQL |
| `jira_attach_file` | Upload attachment |
| `jira_get_transitions` | Get available transitions |

### Git/GitHub Tools (7)
| Tool | Description |
|------|-------------|
| `git_create_worktree` | Create isolated worktree per ticket |
| `git_commit` | Stage and commit with ticket reference |
| `git_push` | Push to remote |
| `git_status` | Get worktree status |
| `git_cleanup_worktree` | Remove worktree after merge |
| `github_create_pr` | Create PR with Jira linking |
| `github_get_pr_status` | Check PR status and CI checks |

### Workflow Tools (14)
| Tool | Description |
|------|-------------|
| `workflow_start` | Start 5-stage workflow |
| `workflow_status` | Get current state |
| `workflow_list` | List all workflows |
| `workflow_advance` | Move to next stage |
| `workflow_pause` | Pause for intervention |
| `workflow_resume` | Resume paused workflow |
| `workflow_update_context` | Update worktree/branch info |
| `workflow_record_failure` | Record stage failure |
| `workflow_get_instructions` | Get stage instructions |
| `workflow_request_approval` | Request human approval |
| `workflow_approve` | Approve request |
| `workflow_reject` | Reject request |
| `workflow_escalate` | Escalate to team |
| `workflow_resolve_escalation` | Resolve escalation |

## Configuration

### Environment Variables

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

### Jira Status Mapping

| Workflow Stage | Jira Status |
|----------------|-------------|
| ticket_import | In Progress |
| planning | In Progress |
| implementation | In Progress |
| qa_verification | Ready for Review |
| pr_generation | Done |

Supported statuses: `Backlog`, `To Do`, `In Progress`, `Ready for Review`, `In Review`, `Done`

## Project Structure

```
jira-to-pr-mcp/
├── src/
│   ├── index.ts                 # Entry point
│   ├── config/                  # Configuration management
│   ├── mcp/
│   │   ├── server.ts            # MCP server setup
│   │   └── tools/               # 27 MCP tools
│   │       ├── jira.tools.ts
│   │       ├── git.tools.ts
│   │       └── workflow.tools.ts
│   ├── workflow/
│   │   ├── engine.ts            # State machine
│   │   ├── stage-executor.ts    # Stage execution
│   │   └── approval-gate.ts     # Approvals & escalation
│   ├── integrations/
│   │   ├── jira/client.ts       # Jira REST API
│   │   └── github/
│   │       ├── client.ts        # GitHub API
│   │       └── git-operations.ts
│   ├── persistence/
│   │   └── workflow-state.repository.ts
│   ├── types/
│   └── errors/
├── docs/
│   ├── USAGE.md                 # Usage guide
│   └── JIRA_SETUP.md            # Jira configuration
├── setup.sh                     # Interactive setup
├── package.json
└── tsconfig.json
```

## Documentation

- [Usage Guide](docs/USAGE.md) - Complete usage instructions and examples
- [Jira Setup](docs/JIRA_SETUP.md) - Jira configuration and setup

## Development

```bash
# Build
npm run build

# Type check
npm run typecheck

# Run in development mode
npm run dev

# Run tests
npm test
```

## How It Works

1. **Claude Code** calls MCP tools to interact with Jira, GitHub, and the workflow engine
2. **Workflow Engine** manages state transitions through 5 stages
3. **Stage Executor** provides instructions for Claude Code at each stage
4. **Approval Gates** pause workflows for human review when configured
5. **PostgreSQL** persists workflow state and audit logs
6. **Jira/GitHub clients** handle external API integrations

The key insight: **Claude Code IS the AI**. This server doesn't call any AI APIs - it provides tools that Claude Code uses to orchestrate the workflow.

## License

MIT
