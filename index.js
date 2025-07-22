const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");
const app = express();
const port = process.env.PORT || 5000;
require("dotenv").config();
const stripe = require("stripe")(process.env.PAYMENT_SECRET_KEY);

app.use(cors());
app.use(express.json());

const decoded = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
  "utf8"
);
const serviceAccount = JSON.parse(decoded);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.aq5ggi6.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();

    const database = client.db("estate_mart");
    const usersCollection = database.collection("users");
    const propertiesCollection = database.collection("properties");
    const reviewsCollection = database.collection("reviews");
    const wishlistsCollection = database.collection("wishlists");
    const offersCollection = database.collection("offers");

    const verifyFBToken = async (req, res, next) => {
      const authHeaders = req.headers.authorization;
      // console.log("headers from middleware", authHeaders);
      if (!authHeaders || !authHeaders.startsWith("Bearer "))
        return res.status(401).send({ message: "unauthorized" });

      const token = authHeaders.split(" ")[1];
      if (!token) return res.status(401).send({ message: "unauthorized" });

      // varify token
      try {
        const decoded = await admin.auth().verifyIdToken(token);
        req.decoded = decoded; // contains email, uid, etc.
        next();
      } catch (error) {
        return res.status(403).json({ error: "Invalid or expired token" });
      }
      // console.log(token);
    };

    const verifyEmail = async (req, res, next) => {
      if (req.decoded.email !== req.query.email) {
        return res.status(403).send("Forbidden");
      }
      next();
    };

    const verifyUser = async (req, res, next) => {
      const query = req.query.email;
      const user = await usersCollection.findOne({ email: query });
      if (!user || user.role !== "user") {
        return res.status(403).send("Forbidden");
      }
      next();
    };
    const verifyAgent = async (req, res, next) => {
      const query = req.query.email;
      const user = await usersCollection.findOne({ email: query });
      if (!user || user.role !== "agent") {
        return res.status(403).send("Forbidden");
      }
      next();
    };
    const verifyAdmin = async (req, res, next) => {
      const query = req.query.email;
      const user = await usersCollection.findOne({ email: query });
      if (!user || user.role !== "admin") {
        return res.status(403).send("Forbidden");
      }
      next();
    };

    const verifyUserOrAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const user = await usersCollection.findOne({ email });

      if (!user || (user.role !== "user" && user.role !== "admin")) {
        return res.status(403).send({ message: "Forbidden" });
      }

      next();
    };

    // for saving user's data
    app.post("/users", async (req, res) => {
      const userInfo = req.body;
      const existingUser = await usersCollection.findOne({
        email: userInfo.email,
      });
      if (existingUser) {
        return res.status(409).send({ message: "User already exists" });
      }
      const result = await usersCollection.insertOne(userInfo);
      res.send(result);
    });

    //🚩 Add New Property API:  This endpoint allows an agent to add a new property listing to the platform.
    // Expected fields: title, description, image, location, price, propertyType,
    app.post(
      "/properties",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const propertyInfo = req.body;
        const result = await propertiesCollection.insertOne(propertyInfo);
        res.status(201).send(result);
      }
    );

    // Get all properties added by a specific agent using their email
    app.get(
      "/agent/properties",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const email = req.query.email;

        if (!email) {
          return res.status(400).send({
            success: false,
            message: "Agent email is required as a query parameter.",
          });
        }

        const properties = await propertiesCollection
          .find({ agentEmail: email })
          .toArray();

        res.send(properties);
      }
    );

    // Get all properties for admin access
    app.get(
      "/admin/properties",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const properties = await propertiesCollection.find().toArray();
        res.send(properties);
      }
    );

    // Update property status (verify or reject) by admin
    app.patch(
      "/admin/properties/:id",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const { id } = req.params;
        const { status } = req.query;

        if (!["verified", "rejected"].includes(status)) {
          return res.status(400).send({
            success: false,
            message: "Invalid status. Must be 'verified' or 'rejected'.",
          });
        }
        const result = await propertiesCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } }
        );

        res.send(result);
      }
    );

    // Get only verified properties for public display
    app.get(
      "/properties/verified",
      verifyFBToken,
      verifyEmail,
      async (req, res) => {
        const verifiedProperties = await propertiesCollection
          .find({ status: "verified" })
          .toArray();

        res.send(verifiedProperties);
      }
    );

    // Get a single property by ID
    app.get("/properties/:id", verifyFBToken, verifyEmail, async (req, res) => {
      const { id } = req.params;
      const property = await propertiesCollection.findOne({
        _id: new ObjectId(id),
      });

      res.send(property);
    });

    // update property by agent
    app.put(
      "/properties/:id",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const id = req.params.id;
        const updatedData = req.body;
        const result = await propertiesCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updatedData }
        );

        res.send(result);
      }
    );

    // delete property by agent
    app.delete(
      "/properties/:id",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const id = req.params.id;
        const result = await propertiesCollection.deleteOne({
          _id: new ObjectId(id),
        });

        res.send(result);
      }
    );

    // Save a new user review for a property
    app.post("/reviews", verifyFBToken, verifyEmail, async (req, res) => {
      const review = req.body;
      const result = await reviewsCollection.insertOne(review);
      res.status(201).send(result);
    });

    // GET  all reviews for a specific property
    app.get(
      "/reviews/property/:id",
      verifyFBToken,
      verifyEmail,
      async (req, res) => {
        const propertyId = req.params.id;
        // console.log(propertyId);
        const reviews = await reviewsCollection
          .find({ propertyId: propertyId })
          .toArray();

        // console.log(reviews);
        res.send(reviews);
      }
    );

    // Get all reviews written by a specific user via email
    app.get(
      "/user/reviews",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const email = req.query.email;
        const userReviews = await reviewsCollection
          .find({ userEmail: email })
          .toArray();
        res.send(userReviews);
      }
    );

    // Delete a review by ID (user or admin both can delete)
    app.delete(
      "/reviews/:id",
      verifyFBToken,
      verifyEmail,
      verifyUserOrAdmin,
      async (req, res) => {
        const { id } = req.params;
        const result = await reviewsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount === 0) {
          return res.status(404).send({
            success: false,
            message: "Review not found or already deleted",
          });
        }

        res.send(result);
      }
    );

    // Get all reviews written by all user's for managing admin
    app.get(
      "/all/reviews",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const reviews = await reviewsCollection.find().toArray();
        res.send(reviews);
      }
    );

    // Save a property to user's wishlist
    app.post(
      "/wishlists",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const wishlist = req.body;
        // Optional: prevent duplicate wishlists
        const exists = await wishlistsCollection.findOne({
          propertyId: wishlist.propertyId,
          userEmail: wishlist.userEmail,
        });

        if (exists) {
          return res.status(409).send({
            success: false,
            message: "Property already in wishlist",
          });
        }

        const result = await wishlistsCollection.insertOne(wishlist);
        res.send(result);
      }
    );

    // Get all wishlist items for a specific user by email
    app.get(
      "/wishlists",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const email = req.query.email;
        const wishlists = await wishlistsCollection
          .find({ userEmail: email })
          .toArray();

        res.send(wishlists);
      }
    );

    // only user can delete property from wishlist
    app.delete(
      "/wishlists/:wishlistId",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const wishlistId = req.params.wishlistId;
        const result = await wishlistsCollection.deleteOne({
          _id: new ObjectId(wishlistId),
        });
        res.send(result);
      }
    );

    // Save a new offer made by a user on a property
    app.post(
      "/offers",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const offer = req.body;

        // Check if user already made an offer for this property
        const exists = await offersCollection.findOne({
          propertyId: offer.propertyId,
          buyerEmail: offer.buyerEmail,
        });

        if (exists) {
          return res.status(409).send({
            success: false,
            message: "You have already made an offer for this property.",
          });
        }

        const result = await offersCollection.insertOne(offer);
        res.send({ success: true, insertedId: result.insertedId });
      }
    );

    // Get all offered items for a specific user by email
    app.get(
      "/user/offers",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const email = req.query.email;
        const offeredProperties = await offersCollection
          .find({ buyerEmail: email })
          .toArray();
        // console.log(offeredProperties);
        res.send(offeredProperties);
      }
    );
    // Get all offered items for a specific  agent by email
    app.get(
      "/agent/offers",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const email = req.query.email;
        const offeredProperties = await offersCollection
          .find({ agentEmail: email })
          .toArray();
        // console.log(offeredProperties);
        res.send(offeredProperties);
      }
    );

    // Agent updates an offer status (accepts or rejects)
    app.patch(
      "/offers/:id",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        try {
          const offerId = req.params.id;
          const status = req.query.status;
          const { propertyId } = req.body; // client থেকে পাঠানো হবে
          // console.log(offerId, status, propertyId);
          if (!["accepted", "rejected"].includes(status)) {
            return res.status(400).send({
              success: false,
              message: "Invalid status. Must be 'accepted' or 'rejected'.",
            });
          }

          // Step 1: Update the selected offer
          const updateTarget = await offersCollection.updateOne(
            { _id: new ObjectId(offerId) },
            { $set: { status: status } }
          );

          let updateOthers = null;

          // Step 2: If accepted, reject all other offers for the same property
          if (status === "accepted") {
            updateOthers = await offersCollection.updateMany(
              {
                propertyId: propertyId,
                _id: { $ne: new ObjectId(offerId) },
              },
              { $set: { status: "rejected" } }
            );
          }

          res.send({
            success: true,
            message:
              status === "accepted"
                ? "Offer accepted and others rejected."
                : "Offer rejected successfully.",
            updatedOffer: updateTarget,
            rejectedOthers: updateOthers || null,
          });
        } catch (error) {
          res.status(500).send({
            success: false,
            message: "Failed to update offer status",
            error: error.message,
          });
        }
      }
    );
    // get all users for managing admin
    app.get(
      "/users",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const users = await usersCollection.find().toArray();
        res.send(users);
      }
    );

    // updated user role by admin
    app.patch(
      "/users/:id/role",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        try {
          const userId = req.params.id;
          const { role } = req.body;

          // Validate role
          const validRoles = ["admin", "agent", "user"];
          if (!validRoles.includes(role)) {
            return res.status(400).send({
              success: false,
              message: "Invalid role. Must be 'admin', 'agent', or 'user'.",
            });
          }

          const result = await usersCollection.updateOne(
            { _id: new ObjectId(userId) },
            { $set: { role: role } }
          );

          if (result.modifiedCount === 0) {
            return res.status(404).send({
              success: false,
              message: "User not found or role is already same",
            });
          }

          res.send({
            success: true,
            message: `Role updated to '${role}' successfully.`,
            result,
          });
        } catch (error) {
          res.status(500).send({
            success: false,
            message: "Failed to update user role",
            error: error.message,
          });
        }
      }
    );

    // deleted user from database and also from firebase
    app.delete(
      "/users/:uid",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const uid = req.params.uid;
        // console.log(uid);
        try {
          // 1. Delete from Firebase
          await admin.auth().deleteUser(uid);

          // 2. Optionally, delete from your database using userEmail or UID
          await usersCollection.deleteOne({ uid });

          res.send({
            success: true,
            message: "User deleted from Firebase and DB.",
          });
        } catch (error) {
          console.error("Error deleting user:", error);
          res.status(500).send({
            success: false,
            message: "Failed to delete user",
            error: error.message,
          });
        }
      }
    );
    // make fraud an agent by admin
    app.patch(
      "/agent/:id/fraud",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        try {
          const userId = req.params.id;

          // Step 1: Mark user as fraud
          const updateUserResult = await usersCollection.updateOne(
            { _id: new ObjectId(userId) },
            { $set: { isFraud: true } }
          );

          // Step 2: Find user's email to delete their properties
          const user = await usersCollection.findOne({
            _id: new ObjectId(userId),
          });
          if (!user) {
            return res.status(404).send({
              success: false,
              message: "User not found.",
            });
          }

          const userEmail = user.email;

          // Step 3: Delete all properties by this user
          const deletePropertiesResult = await propertiesCollection.deleteMany({
            agentEmail: userEmail,
          });

          res.send({
            success: true,
            message: "User marked as fraud and properties deleted.",
            updatedUser: updateUserResult,
            deletedProperties: deletePropertiesResult.deletedCount,
          });
        } catch (error) {
          res.status(500).send({
            success: false,
            message: "Failed to mark user as fraud.",
            error: error.message,
          });
        }
      }
    );

    // single offerd porperty
    app.get(
      "/offered-property/:id",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const { id } = req.params;

        const offeredProperty = await offersCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!offeredProperty) {
          return res.status(404).send({
            success: false,
            message: "Offered property not found.",
          });
        }

        res.send(offeredProperty);
      }
    );

    // create stripe payment intent
    app.post(
      "/create-payment-intent",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const { amountInCents, offeredPropertyId } = req.body;

        try {
          const paymentIntent = await stripe.paymentIntents.create({
            amount: amountInCents, // convert to cents
            currency: "usd",
            payment_method_types: ["card"],
          });

          res.send({
            clientSecret: paymentIntent.client_secret,
          });
        } catch (err) {
          res.status(500).send({ error: err.message });
        }
      }
    );

    // update offerd property status to bought
    app.patch(
      "/offered-property/:id/buy",
      verifyFBToken,
      verifyEmail,
      verifyUser,
      async (req, res) => {
        const propertyId = req.params.id;
        const { transactionId } = req.body;

        if (!transactionId) {
          return res.status(400).send({
            success: false,
            message: "Transaction ID is required.",
          });
        }

        const result = await offersCollection.updateOne(
          { _id: new ObjectId(propertyId) },
          {
            $set: {
              status: "bought",
              transactionId: transactionId,
            },
          }
        );

        if (result.modifiedCount > 0) {
          res.send({
            success: true,
            message: "Property status updated to 'bought' with transaction ID.",
          });
        } else {
          res.send({
            success: false,
            message: "No property updated. Invalid ID or already bought.",
          });
        }
      }
    );

    // agent can see his sold out all properties
    app.get(
      "/agent/sold-properties",
      verifyFBToken,
      verifyEmail,
      verifyAgent,
      async (req, res) => {
        const agentEmail = req.query.email;

        if (!agentEmail) {
          return res.status(400).send({
            success: false,
            message: "Agent email is required.",
          });
        }

        const soldOffers = await offersCollection
          .find({ status: "bought", agentEmail })
          .toArray();

        res.send(soldOffers);
      }
    );

    // access single user information for profile or other important work or checking
    app.get("/user", verifyFBToken, verifyEmail, async (req, res) => {
      const userEmail = req.query.email;

      if (!userEmail) {
        return res.status(400).send({
          success: false,
          message: "Email is required",
        });
      }

      const user = await usersCollection.findOne({ email: userEmail });

      res.send(user);
    });

    // access single user for checking social login, do this social user already exis or not, if not, then save the data in database
    app.get("/user/social-login", async (req, res) => {
      const userEmail = req.query.email;
      // console.log(userEmail);
      if (!userEmail) {
        return res.status(400).send({
          success: false,
          message: "Email is required",
        });
      }

      const user = await usersCollection.findOne({ email: userEmail });
      res.send(user);
    });

    // this api is for latest review section in home page
    app.get("/latest-review", async (req, res) => {
      const result = await reviewsCollection
        .find() // only verified properties
        .sort({ reviewTime: -1 }) // latest first (optional)
        .limit(6)
        .toArray();

      res.send(result);
    });

    // advertise veridied properties by admin
    app.patch(
      "/admin/advertise-property/:id",
      verifyFBToken,
      verifyEmail,
      verifyAdmin,
      async (req, res) => {
        const { id } = req.params;
        const { status } = req.query;

        const result = await propertiesCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { isAdvertised: true } }
        );
        res.send(result);
      }
    );
    // this api is for advertisement section in home page
    app.get("/advertisement", async (req, res) => {
      const result = await propertiesCollection
        .find({ status: "verified", isAdvertised: true }) // only verified properties
        .sort({ createdAt: -1 }) // latest first (optional)
        .limit(8)
        .toArray();

      res.send(result);
    });

    //only login person can see all properties and can sort or search
    app.get(
      "/properties/verified/search-sort",
      verifyFBToken,
      verifyEmail,
      async (req, res) => {
        try {
          const search = req.query.search || "";
          const sort = req.query.sort || "asc"; // asc or desc

          const query = {
            status: "verified",
            location: { $regex: search, $options: "i" },
          };

          const sortOption = sort === "desc" ? -1 : 1;

          const result = await propertiesCollection
            .find(query)
            .sort({ priceMin: sortOption })
            .toArray();

          res.send(result);
        } catch (err) {
          console.error("Error fetching verified properties:", err);
          res.status(500).send({ message: "Internal Server Error" });
        }
      }
    );

    // await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`estate mart app listening on port ${port}`);
});
