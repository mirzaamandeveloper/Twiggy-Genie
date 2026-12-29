🍽️ Twiggy Genie

Your AI-Powered Conversational Food Ordering Assistant

""Live Demo" (https://img.shields.io/badge/Live-Demo-brightgreen)" (https://twiggy-genie-chi-jet.vercel.app/)
""GitHub" (https://img.shields.io/badge/GitHub-Repository-black?logo=github)" (https://github.com/mirzaamandeveloper/Twiggy-Genie)

Twiggy Genie is an AI-powered food discovery and ordering application that allows users to discover restaurants, explore menus, manage their carts, and review orders through a conversational AI experience.

Instead of navigating multiple pages and filters, users can describe what they want in natural language. Twiggy Genie uses Google Gemini and the Model Context Protocol (MCP) to connect AI conversations with structured restaurant, menu, cart, and order-management tools.

🚀 Project Links

Resource| Link
Live Application| https://twiggy-genie-chi-jet.vercel.app/
GitHub Repository| https://github.com/mirzaamandeveloper/Twiggy-Genie
MCP Endpoint| https://twiggy-genie-7xj6.onrender.com/mcp
MCP Health Check| https://twiggy-genie-7xj6.onrender.com/healthz

💡 Problem Statement

Traditional food-ordering applications often require users to navigate multiple screens, apply filters, compare menus, and manually manage their orders.

Twiggy Genie explores a more natural approach: allowing users to communicate their food preferences conversationally while keeping important ordering decisions under their control.

✨ Key Features

1. Conversational AI Food Discovery

- Interact with an AI food assistant using natural language.
- Discover restaurants based on food preferences and requirements.
- Explore restaurant menus through conversational requests.
- Use Google Gemini to interpret requests and select relevant tools.

2. Restaurant and Menu Discovery

- Search across 120 restaurants.
- Explore a dataset of 3,000 dishes.
- Filter using cuisine, budget, dietary preferences, and allergens.
- Retrieve structured restaurant and menu information.

3. Smart Cart Management

- Add dishes to the cart.
- View cart items and quantities.
- Calculate order totals.
- Preview orders before placing them.

4. Secure Order Approval

- Orders require explicit user approval.
- Order previews include calculated totals and confirmation information.
- Orders above ₹2,000 require an additional approval step.
- Server-side validation prevents unauthorized or stale order confirmations.

5. Order Management

- Place approved orders.
- Track order status.
- Cancel eligible orders.
- Maintain ownership checks for user-specific cart and order operations.

🧠 AI + Model Context Protocol (MCP)

One of the main technical aspects of Twiggy Genie is its integration of Google Gemini with the Model Context Protocol (MCP).

MCP provides a structured way for an AI application to communicate with external tools.

Rather than allowing the AI model to directly access the database, Twiggy Genie uses an MCP server that exposes specific tools. The backend validates requests, applies business rules, and communicates with PostgreSQL.

Available MCP Tools

Tool| Purpose
"search_restaurants"| Search restaurants using user preferences
"get_menu"| Retrieve and filter restaurant menus
"add_to_cart"| Add dishes to the user's cart
"view_cart"| Retrieve the current cart
"preview_order"| Calculate and preview an order
"place_order"| Place an explicitly approved order
"track_order"| Retrieve order status and history
"cancel_order"| Cancel an eligible order

Each tool uses structured input and output validation.

🏗️ System Architecture

Twiggy Genie uses a separate frontend application and standalone MCP service.

                 USER
                   |
                   v
          NEXT.JS WEB APPLICATION
              (Vercel)
                   |
                   v
           CHAT API / BACKEND
                   |
                   v
             GOOGLE GEMINI
          AI Understanding & Tool
                Selection
                   |
                   v
              MCP CLIENT
                   |
          Streamable HTTP
                   |
                   v
          STANDALONE MCP SERVER
                (Render)
                   |
                   v
            MCP TOOL LAYER
                   |
          Validation & Business
                Logic
                   |
                   v
              DRIZZLE ORM
                   |
                   v
           NEON POSTGRESQL

Architecture Explanation

1. Frontend: Users interact with the application through the Next.js interface.
2. AI layer: Google Gemini interprets conversational requests and determines which available tools are appropriate.
3. MCP client: Connects the application to the standalone MCP server using Streamable HTTP.
4. MCP server: Exposes structured tools for restaurant discovery and order operations.
5. Business logic: Validates user permissions, dietary restrictions, cart state, prices, and order approvals.
6. Database: Drizzle ORM communicates with PostgreSQL hosted on Neon.
7. Response: Results are returned through the MCP client and AI application to the user.

🛠️ Technology Stack

Category| Technologies
Frontend| Next.js 16, React 19
Programming Language| TypeScript
Styling| Tailwind CSS 4
AI Integration| Google Gemini
AI Tool Integration| Model Context Protocol (MCP)
MCP Transport| Streamable HTTP
Backend| Node.js
Database| PostgreSQL
Database Hosting| Neon
ORM| Drizzle ORM
Validation| Zod
Authentication| Session-based authentication, Argon2id
Testing| Vitest, integration tests
Frontend Deployment| Vercel
MCP Service Deployment| Render

🔐 Security and Reliability

Security is an important part of the project's ordering workflow.

Implemented protections include:

- Password security: Argon2id password hashing.
- Authentication: Secure session-based authentication.
- Token security: Random bearer tokens with hashed storage.
- Request validation: Zod validation for structured inputs.
- Rate limiting: Protection for sensitive endpoints.
- CSRF protection: Same-origin checks for authenticated mutations.
- Trusted proxy handling: Validated proxy identity for production rate limiting.
- User isolation: Cart and order operations are restricted to their owners.
- Approval enforcement: Order placement requires explicit server-recorded approval.
- Allergen protection: Unknown or incomplete allergen information fails closed where restrictions apply.

The AI model does not directly access PostgreSQL or independently authorize order placement.

📊 Dataset and Evaluation

The project includes a structured sample dataset:

Dataset| Records
Restaurants| 120
Dishes| 3,000
Evaluation Intents| 40

Evaluation Results

The deterministic offline evaluation produced the following reported results:

Metric| Result
Total evaluation intents| 40
Assessed and passed| 32
Not assessable| 8
Assessed failures| 0
Observed violations among assessed cases| 0

Note: Eight cases were not assessable. These results should not be interpreted as 40 out of 40 passing or as a completed live production evaluation.

🌐 Deployment Architecture

Twiggy Genie is deployed using two separate services:

Service| Platform| Responsibility
Web application| Vercel| Next.js frontend and application APIs
MCP service| Render| Standalone Node.js MCP server
Database| Neon| PostgreSQL database

The separation allows the web application and MCP server to operate independently.

Free-tier note: The Render free service may spin down after inactivity. Its first request after an idle period can take longer while the service starts.

💻 Run Locally

Prerequisites

- Node.js v23.8.0
- npm
- PostgreSQL database
- Google Gemini API key

1. Clone the repository

git clone https://github.com/mirzaamandeveloper/Twiggy-Genie.git
cd Twiggy-Genie

2. Install dependencies

npm install

3. Configure environment variables

Copy ".env.example" to ".env.local".

For Windows PowerShell:

Copy-Item .env.example .env.local

Configure the required environment variables in ".env.local", including:

- "DATABASE_URL"
- "TEST_DATABASE_URL"
- "AUTH_SECRET"
- "GOOGLE_GENERATIVE_AI_API_KEY"
- "GOOGLE_GENERATIVE_AI_MODEL"
- "APP_URL"

Configure the remaining MCP and trusted-proxy settings according to the project's deployment requirements.

Important: Never commit ".env.local", passwords, database URLs, API keys, or authentication tokens to GitHub.

4. Start the web application

npm run dev

5. Build the standalone MCP service

npm run build:mcp

6. Start the MCP service

npm run start:mcp

7. Run the offline evaluator

npm run eval

Refer to ".env.example", "ARCHITECTURE.md", and the documentation inside "docs/" for detailed configuration, database, testing, and deployment instructions.

📁 Project Structure

Twiggy-Genie/
│
├── app/                  # Next.js application and API routes
├── components/           # Reusable UI components
├── data/                 # Restaurant and dish datasets
├── db/                   # Database schema and configuration
├── docs/                 # Project documentation
├── domain/                # Domain models and business rules
├── lib/                   # Shared application logic
├── public/                # Static assets
├── scripts/               # Development and utility scripts
├── services/
│   └── mcp-service/       # Standalone MCP service
├── tests/                 # Automated tests
│
├── .env.example           # Environment configuration template
├── ARCHITECTURE.md        # Architecture documentation
├── TRACEABILITY.md        # Requirements traceability
├── package.json
└── README.md

🔮 Future Improvements

Potential future enhancements include:

- More advanced conversational recommendations.
- Improved personalized food discovery.
- Expanded restaurant and menu datasets.
- Better cold-start handling and MCP service availability.
- More comprehensive automated evaluation.
- Integration with real restaurant and delivery services.
- Enhanced analytics and recommendation capabilities.

🎯 What Makes Twiggy Genie Different?

Twiggy Genie combines conversational AI with a structured tool-execution architecture.

Its main technical contributions are:

1. Natural-language food discovery powered by Gemini.
2. MCP-based integration between AI and backend tools.
3. A separate, independently deployed MCP service.
4. Shared business logic across API and MCP operations.
5. Secure, user-specific cart and order management.
6. Explicit approval enforcement before order placement.

The project demonstrates how AI applications can move beyond simple chat responses and interact with real backend workflows while maintaining validation, security, and user control.

👨‍💻 Project Information

Project: Twiggy Genie
Category: AI / Generative AI / Full-Stack Development
Focus: Conversational Food Ordering Assistant
Repository: "mirzaamandeveloper/Twiggy-Genie" (https://github.com/mirzaamandeveloper/Twiggy-Genie)
Live Demo: "Twiggy Genie" (https://twiggy-genie-chi-jet.vercel.app/)

---

Built with a focus on conversational AI, secure backend workflows, and practical MCP integration.
