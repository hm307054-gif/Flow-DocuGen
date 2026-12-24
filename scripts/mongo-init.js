db.getSiblingDB("flow").createUser({
  user: "flow",
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: "readWrite", db: "flow" }],
});
